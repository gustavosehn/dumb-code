const terminalPanelEl = document.getElementById('terminalPanel')
const terminalTabsEl = document.getElementById('terminalTabs')
const terminalTabCoverEl = document.getElementById('terminalTabCover')
const terminalSessionsEl = document.getElementById('terminalSessions')
const terminalNewTabEl = document.getElementById('terminalNewTab')

const terminalSessions = new Map()
let activeTerminalId = null
let terminalPanelOpen = false

const terminalNormalColors = ['#596273', '#ff7b93', '#7ee2a8', '#f7d774', '#6cb6ff', '#d2a8ff', '#5eead4', '#e6edf3']
const terminalBrightColors = ['#8b949e', '#ffa198', '#a5f3b8', '#ffe066', '#4fc3f7', '#ce93d8', '#4dd0e1', '#ffffff']

function getTerminalTabTitle(session) {
    const parts = String(session.cwd || '').split(/[\\/]/).filter(Boolean)
    const folderName = parts.length ? parts[parts.length - 1] : session.cwd
    return folderName ? `${folderName} — cmd.exe` : 'cmd.exe'
}

function renderTerminalTabs() {
    if (!terminalTabsEl) return

    terminalTabsEl.innerHTML = ''
    terminalSessions.forEach(session => {
        const tabEl = document.createElement('div')
        tabEl.className = 'tab terminal-tab' + (session.id === activeTerminalId ? ' active' : '')

        const labelEl = document.createElement('span')
        labelEl.className = 'tab-name'
        labelEl.textContent = getTerminalTabTitle(session)

        const closeEl = document.createElement('button')
        closeEl.className = 'tab-close'
        closeEl.textContent = '×'
        closeEl.addEventListener('click', (e) => {
            e.stopPropagation()
            closeTerminalSession(session.id)
        })

        tabEl.appendChild(labelEl)
        tabEl.appendChild(closeEl)
        tabEl.addEventListener('click', () => setActiveTerminalSession(session.id))
        terminalTabsEl.appendChild(tabEl)
    })

    if (terminalTabCoverEl) {
        const activeTabEl = terminalTabsEl.querySelector('.tab.active')
        if (activeTabEl) {
            const activeRect = activeTabEl.getBoundingClientRect()
            const wrapperRect = terminalTabsEl.parentElement.getBoundingClientRect()
            const zoom = parseFloat(document.body.style.zoom) / 100 || 1
            terminalTabCoverEl.style.display = 'block'
            terminalTabCoverEl.style.left = ((activeRect.left - wrapperRect.left) / zoom) + 'px'
            terminalTabCoverEl.style.width = (activeRect.width / zoom) + 'px'
        } else {
            terminalTabCoverEl.style.display = 'none'
        }
    }
}

function setActiveTerminalSession(id) {
    const session = terminalSessions.get(id)
    if (!session) return

    activeTerminalId = id
    terminalSessions.forEach(otherSession => {
        otherSession.contentEl.classList.toggle('active', otherSession.id === id)
    })
    renderTerminalTabs()
    session.contentEl.focus()
}

function ensureTerminalLine(session, lineIndex) {
    while (session.lines.length <= lineIndex) session.lines.push({ cells: [] })
}

function trimTerminalLines(session) {
    while (session.lines.length > 1000) {
        session.lines.shift()
        session.cursorLine = Math.max(0, session.cursorLine - 1)
        if (session.savedCursor) session.savedCursor.line = Math.max(0, session.savedCursor.line - 1)
    }
}

function writeTerminalCell(session, char, isError) {
    if (session.cursorCol >= session.cols) {
        session.cursorLine += 1
        session.cursorCol = 0
    }

    ensureTerminalLine(session, session.cursorLine)
    session.lines[session.cursorLine].cells[session.cursorCol] = {
        ch: char,
        fg: session.ansiFg || (isError ? '#ffa198' : null),
        bg: session.ansiBg,
        bold: session.ansiBold
    }
    session.cursorCol += 1
}

function applyTerminalSgr(session, params) {
    const codes = params === '' ? [0] : params.split(';').map(part => part === '' ? 0 : parseInt(part, 10))

    for (const code of codes) {
        if (code === 0) {
            session.ansiFg = null
            session.ansiBg = null
            session.ansiBold = false
        } else if (code === 1) {
            session.ansiBold = true
        } else if (code === 22) {
            session.ansiBold = false
        } else if (code >= 30 && code <= 37) {
            session.ansiFg = terminalNormalColors[code - 30]
        } else if (code === 39) {
            session.ansiFg = null
        } else if (code >= 40 && code <= 47) {
            session.ansiBg = terminalNormalColors[code - 40]
        } else if (code === 49) {
            session.ansiBg = null
        } else if (code >= 90 && code <= 97) {
            session.ansiFg = terminalBrightColors[code - 90]
        } else if (code >= 100 && code <= 107) {
            session.ansiBg = terminalBrightColors[code - 100]
        }
    }
}

function handleTerminalCsi(session, params, finalChar) {
    const privateMode = params.startsWith('?')
    const cleanParams = privateMode ? params.substring(1) : params
    const values = cleanParams === '' ? [] : cleanParams.split(';').map(part => part === '' ? NaN : parseInt(part, 10))
    const firstValue = values[0] || 1

    if (finalChar === 'm') {
        applyTerminalSgr(session, params)
        return
    }

    if (privateMode) {
        if (values.includes(1049) || values.includes(1047) || values.includes(47)) {
            if (finalChar === 'h') {
                session.altSaved = { lines: session.lines, cursorLine: session.cursorLine, cursorCol: session.cursorCol }
                session.lines = [{ cells: [] }]
                session.cursorLine = 0
                session.cursorCol = 0
            } else if (finalChar === 'l' && session.altSaved) {
                session.lines = session.altSaved.lines
                session.cursorLine = session.altSaved.cursorLine
                session.cursorCol = session.altSaved.cursorCol
                session.altSaved = null
            }
        }
        return
    }

    if (finalChar === 'A') {
        session.cursorLine = Math.max(0, session.cursorLine - firstValue)
    } else if (finalChar === 'B' || finalChar === 'e') {
        session.cursorLine += firstValue
        ensureTerminalLine(session, session.cursorLine)
    } else if (finalChar === 'C') {
        session.cursorCol = Math.min(session.cols - 1, session.cursorCol + firstValue)
    } else if (finalChar === 'D') {
        session.cursorCol = Math.max(0, session.cursorCol - firstValue)
    } else if (finalChar === 'E') {
        session.cursorLine += firstValue
        session.cursorCol = 0
        ensureTerminalLine(session, session.cursorLine)
    } else if (finalChar === 'F') {
        session.cursorLine = Math.max(0, session.cursorLine - firstValue)
        session.cursorCol = 0
    } else if (finalChar === 'G' || finalChar === '`') {
        session.cursorCol = Math.max(0, Math.min(session.cols - 1, firstValue - 1))
    } else if (finalChar === 'H' || finalChar === 'f') {
        const targetRow = values[0] || 1
        const targetCol = values[1] || 1
        session.cursorCol = Math.max(0, Math.min(session.cols - 1, targetCol - 1))
        session.cursorLine = session.lines.length > session.visibleRows
            ? Math.max(0, session.lines.length - session.visibleRows + (targetRow - 1))
            : targetRow - 1
        ensureTerminalLine(session, session.cursorLine)
    } else if (finalChar === 'J') {
        const mode = values[0] || 0
        ensureTerminalLine(session, session.cursorLine)
        if (mode === 2 || mode === 3) {
            session.lines = [{ cells: [] }]
            session.cursorLine = 0
            session.cursorCol = 0
        } else if (mode === 1) {
            for (let lineIndex = 0; lineIndex < session.cursorLine; lineIndex++) session.lines[lineIndex].cells = []
            session.lines[session.cursorLine].cells = session.lines[session.cursorLine].cells.map((cell, index) => index <= session.cursorCol ? { ch: ' ', fg: null, bg: null, bold: false } : cell)
        } else {
            session.lines[session.cursorLine].cells.length = session.cursorCol
            session.lines.length = session.cursorLine + 1
        }
    } else if (finalChar === 'K') {
        const mode = values[0] || 0
        ensureTerminalLine(session, session.cursorLine)
        const cells = session.lines[session.cursorLine].cells
        if (mode === 2) {
            session.lines[session.cursorLine].cells = []
        } else if (mode === 1) {
            session.lines[session.cursorLine].cells = cells.map((cell, index) => index <= session.cursorCol ? { ch: ' ', fg: null, bg: null, bold: false } : cell)
        } else {
            cells.length = session.cursorCol
        }
    } else if (finalChar === 'L') {
        ensureTerminalLine(session, session.cursorLine)
        for (let i = 0; i < firstValue; i++) session.lines.splice(session.cursorLine, 0, { cells: [] })
        trimTerminalLines(session)
    } else if (finalChar === 'M') {
        ensureTerminalLine(session, session.cursorLine)
        session.lines.splice(session.cursorLine, firstValue)
        ensureTerminalLine(session, session.cursorLine)
    } else if (finalChar === 'P') {
        ensureTerminalLine(session, session.cursorLine)
        session.lines[session.cursorLine].cells.splice(session.cursorCol, firstValue)
    } else if (finalChar === '@') {
        ensureTerminalLine(session, session.cursorLine)
        const cells = session.lines[session.cursorLine].cells
        const blanks = Array.from({ length: firstValue }, () => ({ ch: ' ', fg: null, bg: null, bold: false }))
        cells.splice(session.cursorCol, 0, ...blanks)
    } else if (finalChar === 'X') {
        ensureTerminalLine(session, session.cursorLine)
        const cells = session.lines[session.cursorLine].cells
        for (let i = session.cursorCol; i < Math.min(cells.length, session.cursorCol + firstValue); i++) {
            cells[i] = { ch: ' ', fg: null, bg: null, bold: false }
        }
    } else if (finalChar === 'S') {
        for (let i = 0; i < firstValue; i++) {
            session.lines.shift()
            session.lines.push({ cells: [] })
        }
        trimTerminalLines(session)
    } else if (finalChar === 'T') {
        for (let i = 0; i < firstValue; i++) {
            session.lines.pop()
            session.lines.unshift({ cells: [] })
        }
    } else if (finalChar === 's') {
        session.savedCursor = { line: session.cursorLine, col: session.cursorCol }
    } else if (finalChar === 'u') {
        if (session.savedCursor) {
            session.cursorLine = session.savedCursor.line
            session.cursorCol = session.savedCursor.col
            ensureTerminalLine(session, session.cursorLine)
        }
    }
}

function feedTerminalText(session, text, isError) {
    for (const char of text) {
        if (session.escapeState === 'esc') {
            if (char === '[') {
                session.escapeState = 'csi'
                session.csiParams = ''
            } else if (char === ']') {
                session.escapeState = 'osc'
            } else {
                session.escapeState = 'normal'
            }
            continue
        }

        if (session.escapeState === 'osc') {
            if (char === '\x07') session.escapeState = 'normal'
            else if (char === '\x1b') session.escapeState = 'oscEsc'
            continue
        }

        if (session.escapeState === 'oscEsc') {
            session.escapeState = 'normal'
            if (char === '[') {
                session.escapeState = 'csi'
                session.csiParams = ''
            }
            continue
        }

        if (session.escapeState === 'csi') {
            if (/[@-~]/.test(char)) {
                handleTerminalCsi(session, session.csiParams, char)
                session.escapeState = 'normal'
                session.csiParams = ''
            } else {
                session.csiParams += char
            }
            continue
        }

        if (char === '\x1b') {
            session.escapeState = 'esc'
        } else if (char === '\r') {
            session.cursorCol = 0
        } else if (char === '\n') {
            session.cursorLine += 1
            session.cursorCol = 0
            ensureTerminalLine(session, session.cursorLine)
            trimTerminalLines(session)
        } else if (char === '\b') {
            session.cursorCol = Math.max(0, session.cursorCol - 1)
        } else if (char === '\x07') {
            continue
        } else if (char === '\t') {
            const spaces = 8 - (session.cursorCol % 8)
            for (let i = 0; i < spaces; i++) writeTerminalCell(session, ' ', isError)
        } else if (char >= ' ') {
            writeTerminalCell(session, char, isError)
        }
    }

    scheduleTerminalRender(session)
}

function terminalCellsToHtml(cells) {
    let html = ''
    let runStyle = null
    let runText = ''

    const flushRun = () => {
        if (!runText) return
        const escaped = runText.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
        html += runStyle ? `<span style="${runStyle}">${escaped}</span>` : escaped
        runText = ''
        runStyle = null
    }

    for (const cell of cells) {
        const style = cell.cursor
            ? 'background:#6cb6ff;color:#0d1016'
            : [
                cell.fg ? 'color:' + cell.fg : null,
                cell.bg ? 'background:' + cell.bg : null,
                cell.bold ? 'font-weight:700' : null
            ].filter(Boolean).join(';')

        if (style !== runStyle) {
            flushRun()
            runStyle = style
        }
        runText += cell.ch
    }

    flushRun()
    return html
}

function renderTerminalGrid(session) {
    const wasAtBottom = session.contentEl.scrollTop + session.contentEl.clientHeight >= session.contentEl.scrollHeight - 4

    let html = ''
    session.lines.forEach(line => {
        html += '<div class="terminal-line">' + terminalCellsToHtml(line.cells) + '</div>'
    })

    if (!session.busy) {
        const promptCells = []
        for (const char of (session.cwd + '>').split('')) {
            promptCells.push({ ch: char, fg: '#6cb6ff', bg: null, bold: false })
        }
        for (let i = 0; i <= session.inputValue.length; i++) {
            promptCells.push({
                ch: session.inputValue[i] || ' ',
                fg: null,
                bg: null,
                bold: false,
                cursor: i === session.inputCaret
            })
        }

        const cols = session.cols > 0 ? session.cols : 80
        for (let start = 0; start < promptCells.length; start += cols) {
            html += '<div class="terminal-line">' + terminalCellsToHtml(promptCells.slice(start, start + cols)) + '</div>'
        }
    }

    session.gridEl.innerHTML = html

    if (session.stickToBottom || wasAtBottom) {
        session.contentEl.scrollTop = session.contentEl.scrollHeight
    }
}

function scheduleTerminalRender(session) {
    if (session.renderScheduled) return
    session.renderScheduled = true
    requestAnimationFrame(() => {
        session.renderScheduled = false
        renderTerminalGrid(session)
    })
}

function measureTerminalSize(session) {
    const computedStyle = getComputedStyle(session.contentEl)
    if (!session.measureCanvas) session.measureCanvas = document.createElement('canvas')
    const context = session.measureCanvas.getContext('2d')
    context.font = computedStyle.font

    const charWidth = context.measureText('MMMMMMMMMM').width / 10
    const paddingLeft = parseFloat(computedStyle.paddingLeft) || 0
    const paddingRight = parseFloat(computedStyle.paddingRight) || 0
    const paddingTop = parseFloat(computedStyle.paddingTop) || 0
    const paddingBottom = parseFloat(computedStyle.paddingBottom) || 0
    const cols = charWidth ? Math.floor((session.contentEl.clientWidth - paddingLeft - paddingRight) / charWidth) : 80
    const lineHeight = parseFloat(computedStyle.lineHeight) || ((parseFloat(computedStyle.fontSize) || 12) * 1.45)
    const rows = lineHeight ? Math.floor((session.contentEl.clientHeight - paddingTop - paddingBottom) / lineHeight) : 24

    const colsChanged = cols > 0 && cols !== session.cols
    if (cols > 0) session.cols = cols
    if (rows > 0) session.visibleRows = rows
    return colsChanged
}

function appendTerminalData(session, text, isError) {
    session.rawBuffer += text

    if (session.rawBuffer.length > 8192 && !session.rawBuffer.includes('\n')) {
        feedTerminalText(session, session.rawBuffer, isError)
        session.rawBuffer = ''
        return
    }

    let newlineIndex = session.rawBuffer.indexOf('\n')
    while (newlineIndex >= 0) {
        let line = session.rawBuffer.substring(0, newlineIndex)
        session.rawBuffer = session.rawBuffer.substring(newlineIndex + 1)
        if (line.endsWith('\r')) line = line.slice(0, -1)

        const markerIndex = line.indexOf('__DUMB_CWD__')

        let skipEchoedCommand = false
        if (session.expectCommandEcho) {
            session.expectCommandEcho = false
            const trimmedLine = line.trim()
            skipEchoedCommand = !!session.lastSubmittedCommand && (trimmedLine === session.lastSubmittedCommand || trimmedLine === (session.cwd + '>' + session.lastSubmittedCommand))
        }

        if (!skipEchoedCommand && !line.trim().endsWith('echo __DUMB_CWD__%CD%')) {
            if (markerIndex >= 0) {
                if (markerIndex > 0) feedTerminalText(session, line.substring(0, markerIndex), isError)
                session.cwd = line.substring(markerIndex + '__DUMB_CWD__'.length)
                session.busy = false
                renderTerminalTabs()
                scheduleTerminalRender(session)
            } else {
                feedTerminalText(session, line + '\n', isError)
            }
        }

        newlineIndex = session.rawBuffer.indexOf('\n')
    }
}

async function submitTerminalInput(session) {
    const command = session.inputValue

    const line = { cells: [] }
    for (const char of (session.cwd + '>').split('')) line.cells.push({ ch: char, fg: '#6cb6ff', bg: null, bold: false })
    for (const char of command.split('')) line.cells.push({ ch: char, fg: null, bg: null, bold: false })

    session.lines.push(line)
    while (session.lines.length > 1000) session.lines.shift()
    session.cursorLine = session.lines.length
    session.cursorCol = 0
    ensureTerminalLine(session, session.cursorLine)
    session.inputValue = ''
    session.inputCaret = 0
    session.stickToBottom = true

    const trimmedCommand = command.trim().toLowerCase()
    if (trimmedCommand === 'cls' || trimmedCommand === 'clear') {
        session.lines = [{ cells: [] }]
        session.cursorLine = 0
        session.cursorCol = 0
        scheduleTerminalRender(session)
        return
    }

    session.busy = true
    session.lastSubmittedCommand = command
    session.expectCommandEcho = true

    scheduleTerminalRender(session)

    if (!window.dumbAPI) return

    await window.dumbAPI.writeTerminal(session.id, command + '\r\n')
    await window.dumbAPI.writeTerminal(session.id, 'echo __DUMB_CWD__%CD%\r\n')
}

async function pasteTerminalText(session) {
    if (!window.dumbAPI) return

    const text = await window.dumbAPI.readClipboardText()
    if (text) window.dumbAPI.writeTerminal(session.id, text)
}

async function pasteTerminalInput(session) {
    if (!window.dumbAPI) return

    const text = await window.dumbAPI.readClipboardText()
    const cleanText = String(text || '').replace(/[\r\n]+/g, '')
    if (!cleanText) return

    session.inputValue = session.inputValue.substring(0, session.inputCaret) + cleanText + session.inputValue.substring(session.inputCaret)
    session.inputCaret += cleanText.length
    scheduleTerminalRender(session)
}

async function createTerminalSession() {
    if (!window.dumbAPI) return null

    const cwd = typeof projectRootPath !== 'undefined' && projectRootPath ? projectRootPath : ''
    const created = await window.dumbAPI.createTerminal(cwd)
    if (!created) return null

    const contentEl = document.createElement('div')
    contentEl.className = 'terminal-session'
    contentEl.tabIndex = 0
    contentEl.setAttribute('spellcheck', 'false')

    const gridEl = document.createElement('div')
    gridEl.className = 'terminal-grid'
    contentEl.appendChild(gridEl)
    terminalSessionsEl.appendChild(contentEl)

    const session = {
        id: created.id,
        cwd: created.cwd || '',
        rawBuffer: '',
        ansiFg: null,
        ansiBg: null,
        ansiBold: false,
        escapeState: 'normal',
        csiParams: '',
        lines: [{ cells: [] }],
        cursorLine: 0,
        cursorCol: 0,
        savedCursor: null,
        altSaved: null,
        cols: 80,
        visibleRows: 24,
        inputValue: '',
        inputCaret: 0,
        busy: false,
        lastSubmittedCommand: '',
        expectCommandEcho: false,
        stickToBottom: true,
        renderScheduled: false,
        measureCanvas: null,
        contentEl,
        gridEl
    }

    terminalSessions.set(session.id, session)

    const resizeObserver = new ResizeObserver(() => {
        if (measureTerminalSize(session)) scheduleTerminalRender(session)
    })
    resizeObserver.observe(contentEl)
    session.resizeObserver = resizeObserver

    contentEl.addEventListener('scroll', () => {
        session.stickToBottom = contentEl.scrollTop + contentEl.clientHeight >= contentEl.scrollHeight - 4
    })

    contentEl.addEventListener('click', () => {
        contentEl.focus()
    })

    contentEl.addEventListener('keydown', (e) => {
        const selectedText = window.getSelection ? window.getSelection().toString() : ''

        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'c' && selectedText) return

        if (session.busy) {
            e.preventDefault()

            if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'v') {
                pasteTerminalText(session)
            } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'c') {
                if (window.dumbAPI) window.dumbAPI.interruptTerminal(session.id)
            } else if (e.key === 'Enter') {
                if (window.dumbAPI) window.dumbAPI.writeTerminal(session.id, '\r\n')
            } else if (e.key === 'Backspace') {
                if (window.dumbAPI) window.dumbAPI.writeTerminal(session.id, '\b')
            } else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
                if (window.dumbAPI) window.dumbAPI.writeTerminal(session.id, e.key)
            }

            return
        }

        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'v') {
            e.preventDefault()
            pasteTerminalInput(session)
        } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'c') {
            e.preventDefault()
            session.inputValue = ''
            session.inputCaret = 0
            scheduleTerminalRender(session)
        } else if (e.key === 'Enter') {
            e.preventDefault()
            submitTerminalInput(session)
        } else if (e.key === 'Backspace') {
            e.preventDefault()
            if (session.inputCaret > 0) {
                session.inputValue = session.inputValue.substring(0, session.inputCaret - 1) + session.inputValue.substring(session.inputCaret)
                session.inputCaret -= 1
                scheduleTerminalRender(session)
            }
        } else if (e.key === 'Delete') {
            e.preventDefault()
            if (session.inputCaret < session.inputValue.length) {
                session.inputValue = session.inputValue.substring(0, session.inputCaret) + session.inputValue.substring(session.inputCaret + 1)
                scheduleTerminalRender(session)
            }
        } else if (e.key === 'ArrowLeft') {
            e.preventDefault()
            session.inputCaret = Math.max(0, session.inputCaret - 1)
            scheduleTerminalRender(session)
        } else if (e.key === 'ArrowRight') {
            e.preventDefault()
            session.inputCaret = Math.min(session.inputValue.length, session.inputCaret + 1)
            scheduleTerminalRender(session)
        } else if (e.key === 'Home') {
            e.preventDefault()
            session.inputCaret = 0
            scheduleTerminalRender(session)
        } else if (e.key === 'End') {
            e.preventDefault()
            session.inputCaret = session.inputValue.length
            scheduleTerminalRender(session)
        } else if (e.key === 'Tab') {
            e.preventDefault()
            session.inputValue = session.inputValue.substring(0, session.inputCaret) + '\t' + session.inputValue.substring(session.inputCaret)
            session.inputCaret += 1
            scheduleTerminalRender(session)
        } else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
            e.preventDefault()
            session.inputValue = session.inputValue.substring(0, session.inputCaret) + e.key + session.inputValue.substring(session.inputCaret)
            session.inputCaret += 1
            scheduleTerminalRender(session)
        }
    })

    setActiveTerminalSession(session.id)
    scheduleTerminalRender(session)
    return session
}

async function closeTerminalSession(id) {
    const session = terminalSessions.get(id)
    if (!session) return

    const wasActive = activeTerminalId === id
    terminalSessions.delete(id)
    if (wasActive) activeTerminalId = null
    if (session.resizeObserver) session.resizeObserver.disconnect()
    session.contentEl.remove()

    if (window.dumbAPI) await window.dumbAPI.closeTerminal(id)

    if (wasActive) {
        const nextId = terminalSessions.keys().next().value
        if (nextId) setActiveTerminalSession(nextId)
        else renderTerminalTabs()
    } else {
        renderTerminalTabs()
    }
}

function toggleTerminalPanel() {
    terminalPanelOpen = !terminalPanelOpen
    document.body.classList.toggle('terminal-open', terminalPanelOpen)
    terminalPanelEl.classList.toggle('active', terminalPanelOpen)

    if (!terminalPanelOpen) return

    if (terminalSessions.size === 0) {
        createTerminalSession()
    } else {
        const session = terminalSessions.get(activeTerminalId) || terminalSessions.values().next().value
        if (session) setActiveTerminalSession(session.id)
    }
}

if (terminalNewTabEl) {
    terminalNewTabEl.addEventListener('click', () => createTerminalSession())
}

if (window.dumbAPI) {
    window.dumbAPI.onTerminalData((payload) => {
        const session = terminalSessions.get(payload.id)
        if (session) appendTerminalData(session, payload.text, payload.isError)
    })

    window.dumbAPI.onTerminalExit((id) => {
        closeTerminalSession(id)
    })
}
