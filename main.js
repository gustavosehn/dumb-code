const { app, BrowserWindow, ipcMain } = require('electron')
const { execFile } = require('child_process')
const path = require('path')

let mainWin = null

app.whenReady().then(() => {
    mainWin = new BrowserWindow({
        width: 1280,
        height: 720,
        titleBarStyle: 'hidden',
        titleBarOverlay: {
            color: '#292626',
            symbolColor: '#ffffff',
            height: 32
        },
        webPreferences: {
            preload: path.join(__dirname, 'preload.js'),
            contextIsolation: true
        }
    })

    mainWin.loadFile('index.html')
})

ipcMain.on('spawn-task', () => {
    execFile('explorer.exe', ['shell:::{2559a1f3-21d7-11d4-bdaf-00c04f60b9f0}'], () => {})
})

ipcMain.on('apply-theme', (e, theme) => {
    if (mainWin && !mainWin.isDestroyed()) {
        mainWin.webContents.send('apply-theme', theme)
    }
    if (theme === 'light') {
        if (mainWin) mainWin.setTitleBarOverlay({ color: '#e8e8e8', symbolColor: '#000000', height: 32 })
    } else {
        if (mainWin) mainWin.setTitleBarOverlay({ color: '#292626', symbolColor: '#ffffff', height: 32 })
    }
})

app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit()
})
