--[[
Pixora publish service.
A collection set in Lightroom becomes a Pixora collection (gallery) and each
published collection inside it becomes a set. A published collection on its
own becomes a gallery with one set. Edited photos are republished in place,
so their favorites and comments in Pixora are kept.
]]
local LrApplication = import "LrApplication"
local LrDialogs = import "LrDialogs"
local LrErrors = import "LrErrors"
local LrFileUtils = import "LrFileUtils"
local LrTasks = import "LrTasks"
local LrView = import "LrView"

local API = require "PixoraAPI"
local Config = require "PixoraConfig"

local provider = {}

provider.supportsIncrementalPublish = "only"
provider.exportPresetFields = {
  { key = "serverUrl", default = Config.serverUrl or "" },
  { key = "apiToken", default = "" },
}
provider.hideSections = { "exportLocation" }
provider.allowFileFormats = { "JPEG" }
provider.allowColorSpaces = { "sRGB" }
provider.hidePrintResolution = true
provider.canExportVideo = false
provider.supportsCustomSortOrder = false
provider.titleForGoToPublishedCollection = "Open in Pixora"
provider.titleForGoToPublishedPhoto = "Open in Pixora"
provider.small_icon = nil

function provider.startDialog(propertyTable)
  propertyTable.connectionStatus = (propertyTable.apiToken or "") == "" and "Paste a token, then test the connection." or ""
end

local function testConnection(propertyTable)
  LrTasks.startAsyncTask(function()
    local ok, err = API.check(propertyTable)
    if not ok then
      propertyTable.connectionStatus = err
      return
    end
    propertyTable.connectionStatus = "Checking..."
    local me, meErr = API.me(propertyTable)
    if me then
      local who = (me.account and me.account.name) or "your account"
      propertyTable.connectionStatus = "Connected to " .. tostring(who) .. "."
    else
      propertyTable.connectionStatus = meErr
    end
  end)
end

function provider.sectionsForTopOfDialog(f, propertyTable)
  local bind = LrView.bind
  local share = LrView.share
  return {
    {
      title = "Pixora account",
      synopsis = bind { key = "connectionStatus", object = propertyTable },
      f:row {
        f:static_text { title = "Pixora address:", alignment = "right", width = share "pixoraLabel" },
        f:edit_field { value = bind "serverUrl", width_in_chars = 32, immediate = true },
      },
      f:row {
        f:static_text { title = "API token:", alignment = "right", width = share "pixoraLabel" },
        f:password_field { value = bind "apiToken", width_in_chars = 32, immediate = true },
      },
      f:row {
        f:static_text { title = "", width = share "pixoraLabel" },
        f:push_button { title = "Test connection", action = function() testConnection(propertyTable) end },
        f:static_text { title = bind "connectionStatus", fill_horizontal = 1, width_in_chars = 34 },
      },
      f:row {
        f:static_text { title = "", width = share "pixoraLabel" },
        f:static_text {
          title = "Make a token in Pixora under Client Gallery > Tools > Upload API. New galleries start as drafts: publish them in Pixora when you are ready for clients.",
          width_in_chars = 50,
          height_in_lines = 2,
        },
      },
    },
  }
end

function provider.getCollectionBehaviorInfo(publishSettings)
  return {
    defaultCollectionName = "Pixora photos",
    defaultCollectionCanBeDeleted = true,
    canAddCollection = true,
    maxCollectionSetDepth = 1,
  }
end

function provider.metadataThatTriggersRepublish(publishSettings)
  return { default = false, title = true, caption = true, keywords = false, gps = false, dateCreated = true }
end

local function fail(message)
  LrErrors.throwUserError(message or "Pixora did not answer as expected.")
end

-- Make sure the Pixora collection and set exist for this published collection. Returns setId, collectionId.
local function ensureRemote(settings, exportContext)
  local info = exportContext.publishedCollectionInfo
  local session = exportContext.exportSession
  local setId, collectionId = API.splitSetId(info.remoteId)
  if setId and collectionId then
    local found, _, status = API.getCollection(settings, collectionId)
    if found then return setId, collectionId end
    if status ~= 404 then fail("Pixora could not be reached. Try publishing again.") end
    setId, collectionId = nil, nil -- removed in Pixora: make it again below
  end

  local parents = info.parents or {}
  local parent = parents[#parents]
  local setName = info.name or "Photos"
  if parent then
    collectionId = parent.remoteCollectionId
    if collectionId then
      local found = API.getCollection(settings, collectionId)
      if not found then collectionId = nil end
    end
    if not collectionId then
      local made, err = API.createCollection(settings, parent.name or setName, { setName })
      if not made then fail(err) end
      collectionId = made.id
      setId = made.sets and made.sets[1] and made.sets[1].id
      local parentSet = exportContext.publishedCollection and exportContext.publishedCollection:getParent()
      if parentSet then
        LrApplication.activeCatalog():withWriteAccessDo("Link Pixora gallery", function()
          parentSet:setRemoteId(collectionId)
          parentSet:setRemoteUrl(API.galleryUrl(settings, collectionId))
        end, { timeout = 30 })
      end
    end
    if not setId then
      local set, err = API.addSet(settings, collectionId, setName)
      if not set then fail(err) end
      setId = set.id or (set.set and set.set.id)
    end
  else
    local made, err = API.createCollection(settings, setName, { "Photos" })
    if not made then fail(err) end
    collectionId = made.id
    setId = made.sets and made.sets[1] and made.sets[1].id
  end
  if not setId then fail("Pixora did not return the new set.") end
  session:recordRemoteCollectionId(setId .. "@" .. collectionId)
  session:recordRemoteCollectionUrl(API.galleryUrl(settings, collectionId))
  return setId, collectionId
end

function provider.processRenderedPhotos(functionContext, exportContext)
  local settings = exportContext.propertyTable
  local ok, err = API.check(settings)
  if not ok then fail(err) end

  local count = exportContext.exportSession:countRenditions()
  local progress = exportContext:configureProgress {
    title = count == 1 and "Publishing one photo to Pixora" or ("Publishing " .. count .. " photos to Pixora"),
  }
  local setId, collectionId = ensureRemote(settings, exportContext)
  local url = API.galleryUrl(settings, collectionId)

  for i, rendition in exportContext:renditions { stopIfCanceled = true } do
    progress:setPortionComplete((i - 1) / count)
    local rendered, pathOrMessage = rendition:waitForRender()
    if progress:isCanceled() then break end
    if rendered then
      local photoId, uploadErr
      local existing = rendition.publishedPhotoId
      if existing then
        -- Edited in Lightroom: replace the picture, keep the photo's place, favorites and comments.
        local replaced, replaceErr, status = API.replace(settings, existing, pathOrMessage)
        if replaced then
          photoId = existing
        elseif status ~= 404 then
          uploadErr = replaceErr
        end
      end
      if not photoId and not uploadErr then
        photoId, uploadErr = API.upload(settings, collectionId, setId, pathOrMessage)
      end
      LrFileUtils.delete(pathOrMessage)
      if photoId then
        rendition:recordPublishedPhotoId(photoId)
        rendition:recordPublishedPhotoUrl(url)
      else
        rendition:uploadFailed(uploadErr or "Pixora did not take this photo.")
      end
    else
      rendition:uploadFailed(pathOrMessage)
    end
  end
  progress:done()
end

function provider.deletePhotosFromPublishedCollection(publishSettings, arrayOfPhotoIds, deletedCallback)
  for _, photoId in ipairs(arrayOfPhotoIds) do
    -- Removed photos go to Pixora's Trash, where they can be restored for 30 days.
    local done, err, status = API.deletePhoto(publishSettings, photoId)
    if done or status == 404 then
      deletedCallback(photoId)
    else
      fail(err)
    end
  end
end

function provider.renamePublishedCollection(publishSettings, info)
  if not info.remoteId then return end
  local setId, collectionId = API.splitSetId(info.remoteId)
  if setId then
    local done, err = API.renameSet(publishSettings, setId, info.name)
    if not done then fail(err) end
    if #(info.parents or {}) == 0 then
      local renamed, cErr = API.renameCollection(publishSettings, collectionId, info.name)
      if not renamed then fail(cErr) end
    end
  else
    local done, err = API.renameCollection(publishSettings, info.remoteId, info.name)
    if not done then fail(err) end
  end
end

function provider.deletePublishedCollection(publishSettings, info)
  if not info.remoteId then return end
  local setId, collectionId = API.splitSetId(info.remoteId)
  if setId and #(info.parents or {}) > 0 then
    local done, err, status = API.deleteSet(publishSettings, setId)
    -- 404: already gone. 400 or 409 on the last set: the whole gallery goes when its collection set is deleted.
    if not done and status ~= 404 and status ~= 400 and status ~= 409 then fail(err) end
    return
  end
  local id = collectionId or info.remoteId
  local done, err, status = API.deleteCollection(publishSettings, id)
  if not done and status ~= 404 then fail(err) end
end

function provider.goToPublishedCollection(publishSettings, info)
  local _, collectionId = API.splitSetId(info.remoteId)
  local LrHttp = import "LrHttp"
  LrHttp.openUrlInBrowser(API.galleryUrl(publishSettings, collectionId or info.remoteId))
end

return provider
