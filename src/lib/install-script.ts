export const installChanged = "atlas-install";
/** It goes in the page itself, because the browser can send the event before the rest of the code arrives. */
export const installScript = `addEventListener("beforeinstallprompt",function(e){window.atlasInstall=e;dispatchEvent(new Event("${installChanged}"))});addEventListener("appinstalled",function(){window.atlasInstall=null;dispatchEvent(new Event("${installChanged}"))});`;
