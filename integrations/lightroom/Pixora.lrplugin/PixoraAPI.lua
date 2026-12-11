-- Calls to the Pixora token API (/api/v1). Every call returns data, or nil and a message a person can read.
local LrHttp = import "LrHttp"
local LrPathUtils = import "LrPathUtils"
local LrStringUtils = import "LrStringUtils"

local JSON = require "PixoraJSON"

local API = {}

local function base(settings)
  local url = LrStringUtils.trimWhitespace(settings.serverUrl or "")
  url = url:gsub("/+$", "")
  return url .. "/api/v1"
end

local function headers(settings, json)
  local h = { { field = "Authorization", value = "Bearer " .. LrStringUtils.trimWhitespace(settings.apiToken or "") } }
  if json then h[#h + 1] = { field = "Content-Type", value = "application/json" } end
  return h
end

local function answer(body, hdrs)
  if not hdrs or hdrs.error then
    local why = hdrs and hdrs.error and (hdrs.error.name or hdrs.error.errorCode) or "no answer"
    return nil, "Pixora could not be reached (" .. tostring(why) .. "). Check the address and your internet connection.", 0
  end
  local status = tonumber(hdrs.status) or 0
  local data = body and body ~= "" and JSON.decode(body) or {}
  if status >= 200 and status < 300 then return data or {}, nil, status end
  local msg = type(data) == "table" and data.error or nil
  if not msg and type(data) == "table" and data.results and data.results[1] then msg = data.results[1].error end
  if status == 401 then msg = "Pixora did not accept the API token. Make a new one in Client Gallery > Tools and paste it into the Pixora publish settings." end
  return nil, msg or ("Pixora answered " .. status), status
end

function API.check(settings)
  if not settings.serverUrl or settings.serverUrl == "" then return nil, "Add your Pixora address." end
  if not settings.apiToken or settings.apiToken == "" then return nil, "Paste your Pixora API token." end
  return true
end

function API.get(settings, path)
  return answer(LrHttp.get(base(settings) .. path, headers(settings)))
end

function API.send(settings, method, path, body)
  return answer(LrHttp.post(base(settings) .. path, body and JSON.encode(body) or "", headers(settings, true), method))
end

function API.me(settings)
  return API.get(settings, "/me")
end

function API.createCollection(settings, name, setNames)
  return API.send(settings, "POST", "/collections", { name = name, sets = setNames })
end

function API.renameCollection(settings, id, name)
  return API.send(settings, "PATCH", "/collections/" .. id, { name = name })
end

function API.deleteCollection(settings, id)
  return API.send(settings, "DELETE", "/collections/" .. id .. "?confirm=" .. id)
end

function API.getCollection(settings, id)
  return API.get(settings, "/collections/" .. id)
end

function API.addSet(settings, collectionId, name)
  return API.send(settings, "POST", "/collections/" .. collectionId .. "/sets", { name = name })
end

function API.renameSet(settings, setId, name)
  return API.send(settings, "PATCH", "/sets/" .. setId, { name = name })
end

function API.deleteSet(settings, setId)
  return API.send(settings, "DELETE", "/sets/" .. setId .. "?photos=delete")
end

local function filePart(path)
  return { name = "file", filePath = path, fileName = LrPathUtils.leafName(path), contentType = "image/jpeg" }
end

function API.upload(settings, collectionId, setId, path)
  local content = { filePart(path) }
  if setId and setId ~= "" then table.insert(content, 1, { name = "setId", value = setId }) end
  local data, err, status = answer(LrHttp.postMultipart(base(settings) .. "/collections/" .. collectionId .. "/photos", content, headers(settings)))
  if not data then return nil, err, status end
  local first = data.results and data.results[1]
  if first and first.ok and first.photoId then return first.photoId end
  return nil, (first and first.error) or "Pixora did not take this photo."
end

function API.replace(settings, photoId, path)
  return answer(LrHttp.postMultipart(base(settings) .. "/photos/" .. photoId .. "/file", { filePart(path) }, headers(settings)))
end

function API.deletePhoto(settings, photoId)
  return API.send(settings, "DELETE", "/photos/" .. photoId)
end

-- remote ids: a collection set holds the Pixora collection id; a published collection holds "setId@collectionId".
function API.splitSetId(remoteId)
  if not remoteId then return nil, nil end
  local setId, collectionId = tostring(remoteId):match("^([^@]+)@(.+)$")
  return setId, collectionId
end

function API.galleryUrl(settings, collectionId)
  return (settings.serverUrl or ""):gsub("/+$", "") .. "/collections/" .. collectionId
end

return API
