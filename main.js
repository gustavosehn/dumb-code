const { app, BrowserWindow, clipboard, dialog, ipcMain, shell } = require('electron')
const { execFile, spawn } = require('child_process')
const fs = require('fs')
const os = require('os')
const path = require('path')
const { pathToFileURL } = require('url')

let mainWin = null
let terminalCounter = 0
const terminals = new Map()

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
        const child = scanNode(path.join(currentPath, entryName))
        if (child) children.push(child)
    }

    return { name, type: 'folder', path: currentPath, children }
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

function getProcessChildPids(parentPid) {
    return new Promise((resolve) => {
        execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', 'Get-CimInstance Win32_Process | Select-Object ProcessId,ParentProcessId | ConvertTo-Json -Compress'], (error, stdout) => {
            if (error) {
                resolve([])
                return
            }

            try {
                const parsed = JSON.parse(stdout || '[]')
                const processes = Array.isArray(parsed) ? parsed : [parsed]
                resolve(processes.filter(p => p.ParentProcessId === parentPid).map(p => p.ProcessId))
            } catch {
                resolve([])
            }
        })
    })
}

function killProcessTree(pid) {
    return new Promise((resolve) => {
        execFile('taskkill.exe', ['/PID', String(pid), '/T', '/F'], () => resolve())
    })
}

ipcMain.handle('create-terminal', (e, cwd) => {
    let startPath = os.homedir()
    try {
        if (cwd && fs.statSync(cwd).isDirectory()) startPath = cwd
    } catch {}

    terminalCounter += 1
    const id = 'terminal-' + terminalCounter

    let proc
    try {
        proc = spawn('cmd.exe', ['/d', '/q'], { cwd: startPath, windowsHide: true, env: process.env })
    } catch {
        return null
    }

    terminals.set(id, proc)

    const utf8Decoder = new TextDecoder('utf-8')
    const stderrDecoder = new TextDecoder('utf-8')
    let pendingBytes = Buffer.alloc(0)
    let decodedUtf8 = false

    const decodeStdout = (data) => {
        if (decodedUtf8) return utf8Decoder.decode(data, { stream: true })

        pendingBytes = Buffer.concat([pendingBytes, data])
        const firstNewline = pendingBytes.indexOf(10)
        const secondNewline = firstNewline >= 0 ? pendingBytes.indexOf(10, firstNewline + 1) : -1
        if (secondNewline < 0) return ''

        let text = pendingBytes.subarray(0, secondNewline + 1).toString('latin1')
        const rest = pendingBytes.subarray(secondNewline + 1)
        pendingBytes = Buffer.alloc(0)
        decodedUtf8 = true
        if (rest.length) text += utf8Decoder.decode(rest, { stream: true })
        return text
    }

    proc.stdout.on('data', (data) => {
        const text = decodeStdout(data)
        if (text && mainWin && !mainWin.isDestroyed()) {
            mainWin.webContents.send('terminal-data', { id, text, isError: false })
        }
    })

    proc.stderr.on('data', (data) => {
        const text = stderrDecoder.decode(data, { stream: true })
        if (text && mainWin && !mainWin.isDestroyed()) {
            mainWin.webContents.send('terminal-data', { id, text, isError: true })
        }
    })

    proc.stdin.write('@echo off\r\n')
    proc.stdin.write('chcp 65001 >nul\r\n')

    proc.on('exit', () => {
        terminals.delete(id)
        if (mainWin && !mainWin.isDestroyed()) {
            mainWin.webContents.send('terminal-exit', id)
        }
    })

    return { id, cwd: startPath }
})

ipcMain.handle('write-terminal', (e, id, text) => {
    const proc = terminals.get(id)
    if (proc && proc.stdin.writable) proc.stdin.write(text)
})

ipcMain.handle('close-terminal', (e, id) => {
    const proc = terminals.get(id)
    if (!proc) return
    terminals.delete(id)
    proc.stdin.end()
    proc.kill()
})

ipcMain.handle('interrupt-terminal', async (e, id) => {
    const proc = terminals.get(id)
    if (!proc || proc.pid === undefined) return

    const childPids = await getProcessChildPids(proc.pid)
    for (const childPid of childPids) await killProcessTree(childPid)
})

ipcMain.handle('clipboard-write', (e, text) => {
    clipboard.writeText(text || '')
})

ipcMain.handle('clipboard-read', () => clipboard.readText())

app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit()
})
