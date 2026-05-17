const { contextBridge } = require("electron");

contextBridge.exposeInMainWorld(
  "minflowDesktop",
  Object.freeze({
    isDesktop: true,
  })
);
