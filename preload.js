const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('dumbAPI', {
    spawnTask: () => ipcRenderer.send('spawn-task'),
    applyTheme: (theme) => ipcRenderer.send('apply-theme', theme),
    onApplyTheme: (cb) => ipcRenderer.on('apply-theme', (e, theme) => cb(theme))
})
