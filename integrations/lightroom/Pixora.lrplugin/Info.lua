--[[
Pixora publish service for Lightroom Classic (D01).
Install: File > Plug-in Manager > Add, then pick this Pixora.lrplugin folder.
]]
return {
  LrSdkVersion = 6.0,
  LrSdkMinimumVersion = 6.0,
  LrToolkitIdentifier = "app.pixora.lightroom.publish",
  LrPluginName = "Pixora",
  LrPluginInfoUrl = "https://mypixora.com",
  LrExportServiceProvider = {
    title = "Pixora",
    file = "PixoraPublishServiceProvider.lua",
  },
  VERSION = { major = 1, minor = 0, revision = 0, build = 1 },
}
