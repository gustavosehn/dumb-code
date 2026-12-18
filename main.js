const { app, BrowserWindow, clipboard, dialog, ipcMain, shell } = require('electron')
const { execFile } = require('child_process')
const fs = require('fs')
const os = require('os')
const path = require('path')
const { pathToFileURL } = require('url')

let mainWin = null
let terminalCounter = 0
const terminals = new Map()

if (!app.requestSingleInstanceLock()) {
    const secondaryUserDataPath = path.join(os.tmpdir(), 'dumb-code-' + process.pid)
    fs.mkdirSync(secondaryUserDataPath, { recursive: true })
    app.setPath('userData', secondaryUserDataPath)
}

app.commandLine.appendSwitch('disable-gpu-shader-disk-cache')
app.commandLine.appendSwitch('disable-features', 'SkiaGraphiteUsePersistentCache,GpuPersistentCache,SkiaGraphiteDawnUsePersistentCache')

const themeFilePath = path.join(os.homedir(), '.dumb', 'theme.json')
const projectFilePath = path.join(os.homedir(), '.dumb', 'project.json')

const themeTitleBarColors = {
    dark: { color: '#292626', symbolColor: '#ffffff' },
    light: { color: '#e8e8e8', symbolColor: '#000000' },
    'dark-blue': { color: '#202734', symbolColor: '#ffffff' }
}

function loadTheme() {
    try {
        const theme = JSON.parse(fs.readFileSync(themeFilePath, 'utf8')).theme
        return ['dark', 'light', 'dark-blue'].includes(theme) ? theme : 'dark'
    } catch {
        return 'dark'
    }
}

function saveTheme(theme) {
    if (!['dark', 'light', 'dark-blue'].includes(theme)) return
    fs.mkdirSync(path.dirname(themeFilePath), { recursive: true })
    fs.writeFileSync(themeFilePath, JSON.stringify({ theme }))
}

function ensureStateFiles() {
    fs.mkdirSync(path.dirname(themeFilePath), { recursive: true })
    if (!fs.existsSync(themeFilePath)) fs.writeFileSync(themeFilePath, JSON.stringify({ theme: 'dark' }))
    if (!fs.existsSync(projectFilePath)) fs.writeFileSync(projectFilePath, JSON.stringify({}))
}

function loadProjectPath() {
    try {
        const projectPath = JSON.parse(fs.readFileSync(projectFilePath, 'utf8')).path
        return projectPath && fs.statSync(projectPath).isDirectory() ? projectPath : null
    } catch {
        return null
    }
}

function saveProjectPath(projectPath) {
    fs.mkdirSync(path.dirname(projectFilePath), { recursive: true })
    fs.writeFileSync(projectFilePath, JSON.stringify(projectPath ? { path: projectPath } : {}))
}

function scanNode(currentPath) {
    let stat
    try {
        stat = fs.statSync(currentPath)
    } catch {
        return null
    }

    const name = path.basename(currentPath) || currentPath

    if (!stat.isDirectory()) return { name, type: 'file', path: currentPath }

    const children = []
    for (const entryName of fs.readdirSync(currentPath)) {
        const entryPath = path.join(currentPath, entryName)

        let entryStat
        try {
            entryStat = fs.statSync(entryPath)
        } catch {
            continue
        }

        const entryType = entryStat.isDirectory() ? 'folder' : 'file'
        const child = { name: entryName, type: entryType, path: entryPath }
        if (entryType === 'folder') child.childrenLoaded = false
        children.push(child)
    }

    return { name, type: 'folder', path: currentPath, children, childrenLoaded: true }
}

function copyPathAt(sourcePath, destinationPath) {
    const stat = fs.statSync(sourcePath)

    if (stat.isDirectory()) {
        fs.mkdirSync(destinationPath, { recursive: true })
        for (const entryName of fs.readdirSync(sourcePath)) {
            copyPathAt(path.join(sourcePath, entryName), path.join(destinationPath, entryName))
        }
    } else {
        fs.mkdirSync(path.dirname(destinationPath), { recursive: true })
        fs.copyFileSync(sourcePath, destinationPath)
    }
}

function copyFolderContents(sourcePath, destinationPath) {
    fs.mkdirSync(destinationPath, { recursive: true })
    for (const entryName of fs.readdirSync(sourcePath)) {
        copyPathAt(path.join(sourcePath, entryName), path.join(destinationPath, entryName))
    }
}

app.whenReady().then(() => {
    ensureStateFiles()
    const theme = loadTheme()

    mainWin = new BrowserWindow({
        width: 1280,
        height: 920,
        icon: path.join(__dirname, 'img', 'icon.png'),
        titleBarStyle: 'hidden',
        titleBarOverlay: {
            color: themeTitleBarColors[theme].color,
            symbolColor: themeTitleBarColors[theme].symbolColor,
            height: 32
        },
        webPreferences: {
            preload: path.join(__dirname, 'preload.js'),
            contextIsolation: true
        }
    })

    mainWin.loadFile('index.html')

    mainWin.webContents.once('did-finish-load', () => {
        mainWin.webContents.send('apply-theme', theme)
    })
})

ipcMain.on('spawn-task', () => {
    execFile('explorer.exe', ['shell:::{2559a1f3-21d7-11d4-bdaf-00c04f60b9f0}'], () => {})
})

ipcMain.on('apply-theme', (e, theme) => {
    saveTheme(theme)

    if (mainWin && !mainWin.isDestroyed()) {
        mainWin.webContents.send('apply-theme', theme)
        const titleBarColors = themeTitleBarColors[theme] || themeTitleBarColors.dark
        mainWin.setTitleBarOverlay({ color: titleBarColors.color, symbolColor: titleBarColors.symbolColor, height: 32 })
    }
})

ipcMain.handle('get-project-path', () => loadProjectPath())

ipcMain.handle('set-project-path', (e, projectPath) => {
    saveProjectPath(projectPath || null)
})

ipcMain.handle('open-file-dialog', async () => {
    const result = await dialog.showOpenDialog({ properties: ['openFile'] })
    return result.canceled ? null : result.filePaths[0] || null
})

ipcMain.handle('open-folder-dialog', async () => {
    const result = await dialog.showOpenDialog({ properties: ['openDirectory'] })
    return result.canceled ? null : result.filePaths[0] || null
})

ipcMain.handle('open-create-folder-dialog', async () => {
    const result = await dialog.showOpenDialog({ properties: ['openDirectory', 'createDirectory'] })
    return result.canceled ? null : result.filePaths[0] || null
})

ipcMain.handle('open-save-file-dialog', async (e, defaultPath) => {
    const result = await dialog.showSaveDialog({ defaultPath: defaultPath || 'untitled' })
    return result.canceled ? null : result.filePath || null
})

ipcMain.handle('show-delete-confirm', async (e, name, isFolder) => {
    const options = {
        type: 'warning',
        title: isFolder ? 'Delete Folder' : 'Delete File',
        message: `Move "${name}" to the Recycle Bin?`,
        detail: isFolder ? 'This folder and its contents will be moved to the Recycle Bin.' : 'This file will be moved to the Recycle Bin.',
        buttons: ['Cancel', 'Delete'],
        defaultId: 0,
        cancelId: 0
    }
    const result = mainWin && !mainWin.isDestroyed()
        ? await dialog.showMessageBox(mainWin, options)
        : await dialog.showMessageBox(options)
    return result.response === 1
})

ipcMain.handle('read-file', (e, filePath) => {
    try {
        return fs.statSync(filePath).isFile() ? fs.readFileSync(filePath, 'utf8') : null
    } catch {
        return null
    }
})

ipcMain.handle('get-media-url', (e, filePath) => {
    try {
        return fs.statSync(filePath).isFile() ? pathToFileURL(filePath).href : null
    } catch {
        return null
    }
})

ipcMain.handle('write-file', (e, filePath, content) => {
    try {
        fs.mkdirSync(path.dirname(filePath), { recursive: true })
        fs.writeFileSync(filePath, content || '', 'utf8')
        return true
    } catch {
        return false
    }
})

ipcMain.handle('scan-folder', (e, folderPath) => {
    try {
        const scanned = scanNode(folderPath)
        return scanned && scanned.type === 'folder' ? scanned : null
    } catch {
        return null
    }
})

ipcMain.handle('create-file', (e, filePath) => {
    try {
        fs.mkdirSync(path.dirname(filePath), { recursive: true })
        fs.writeFileSync(filePath, '', { flag: 'wx' })
        return true
    } catch {
        return false
    }
})

ipcMain.handle('create-folder', (e, folderPath) => {
    try {
        fs.mkdirSync(folderPath)
        return true
    } catch {
        return false
    }
})

ipcMain.handle('rename-path', (e, oldPath, newPath) => {
    try {
        fs.mkdirSync(path.dirname(newPath), { recursive: true })
        fs.renameSync(oldPath, newPath)
        return true
    } catch {
        return false
    }
})

ipcMain.handle('trash-path', async (e, filePath) => {
    try {
        await shell.trashItem(filePath)
        return true
    } catch {
        return false
    }
})

ipcMain.handle('copy-path', (e, sourcePath, destinationPath) => {
    try {
        copyPathAt(sourcePath, destinationPath)
        return true
    } catch {
        return false
    }
})

ipcMain.handle('copy-folder-contents', (e, sourcePath, destinationPath) => {
    try {
        copyFolderContents(sourcePath, destinationPath)
        return true
    } catch {
        return false
    }
})

ipcMain.handle('create-terminal', (e, cwd, cols, rows) => {
    let startPath = os.homedir()
    try {
        if (cwd && fs.statSync(cwd).isDirectory()) startPath = cwd
    } catch {}

    terminalCounter += 1
    const id = 'terminal-' + terminalCounter

    let proc
    try {
        const pty = require('node-pty')
        proc = pty.spawn('cmd.exe', [], {
            name: 'xterm-color',
            cols: cols > 0 ? cols : 80,
            rows: rows > 0 ? rows : 24,
            cwd: startPath,
            env: process.env
        })
    } catch {
        return null
    }

    terminals.set(id, proc)

    proc.onData((data) => {
        if (mainWin && !mainWin.isDestroyed()) {
            mainWin.webContents.send('terminal-data', { id, text: String(data) })
        }
    })

    proc.onExit(() => {
        terminals.delete(id)
        if (mainWin && !mainWin.isDestroyed()) {
            mainWin.webContents.send('terminal-exit', id)
        }
    })

    return { id, cwd: startPath }
})

ipcMain.handle('write-terminal', (e, id, text) => {
    const proc = terminals.get(id)
    if (!proc) return

    try {
        proc.write(text)
    } catch {}
})

ipcMain.handle('resize-terminal', (e, id, cols, rows) => {
    const proc = terminals.get(id)
    if (!proc || !(cols > 0) || !(rows > 0)) return

    try {
        proc.resize(cols, rows)
    } catch {}
})

ipcMain.handle('close-terminal', (e, id) => {
    const proc = terminals.get(id)
    if (!proc) return
    terminals.delete(id)

    try {
        proc.kill()
    } catch {}
})

ipcMain.handle('clipboard-write', (e, text) => {
    clipboard.writeText(text || '')
})

ipcMain.handle('clipboard-read', () => clipboard.readText())

app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit()
})
