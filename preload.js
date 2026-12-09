const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('dumbAPI', {
    spawnTask: () => ipcRenderer.send('spawn-task'),
    applyTheme: (theme) => ipcRenderer.send('apply-theme', theme),
    onApplyTheme: (cb) => ipcRenderer.on('apply-theme', (e, theme) => cb(theme)),
    getProjectPath: () => ipcRenderer.invoke('get-project-path'),
    setProjectPath: (projectPath) => ipcRenderer.invoke('set-project-path', projectPath),
    openFileDialog: () => ipcRenderer.invoke('open-file-dialog'),
    openFolderDialog: () => ipcRenderer.invoke('open-folder-dialog'),
    openCreateFolderDialog: () => ipcRenderer.invoke('open-create-folder-dialog'),
    openSaveFileDialog: (defaultPath) => ipcRenderer.invoke('open-save-file-dialog', defaultPath),
    showDeleteConfirm: (name, isFolder) => ipcRenderer.invoke('show-delete-confirm', name, isFolder),
    readFile: (filePath) => ipcRenderer.invoke('read-file', filePath),
    getMediaUrl: (filePath) => ipcRenderer.invoke('get-media-url', filePath),
    writeFile: (filePath, content) => ipcRenderer.invoke('write-file', filePath, content),
    scanFolder: (folderPath) => ipcRenderer.invoke('scan-folder', folderPath),
    createFile: (filePath) => ipcRenderer.invoke('create-file', filePath),
    createFolder: (folderPath) => ipcRenderer.invoke('create-folder', folderPath),
    renamePath: (oldPath, newPath) => ipcRenderer.invoke('rename-path', oldPath, newPath),
    trashPath: (filePath) => ipcRenderer.invoke('trash-path', filePath),
    copyPath: (sourcePath, destinationPath) => ipcRenderer.invoke('copy-path', sourcePath, destinationPath),
    copyFolderContents: (sourcePath, destinationPath) => ipcRenderer.invoke('copy-folder-contents', sourcePath, destinationPath),
    copyText: (text) => ipcRenderer.invoke('clipboard-write', text),
    readClipboardText: () => ipcRenderer.invoke('clipboard-read')
})
