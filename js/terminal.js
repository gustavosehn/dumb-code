const terminalPanelEl = document.getElementById('terminalPanel')
const terminalTabsEl = document.getElementById('terminalTabs')
const terminalTabCoverEl = document.getElementById('terminalTabCover')
const terminalSessionsEl = document.getElementById('terminalSessions')
const terminalNewTabEl = document.getElementById('terminalNewTab')

const terminalSessions = new Map()
let activeTerminalId = null
let terminalPanelOpen = false
let lastTerminalZoom = null

function getTerminalTabTitle(session) {
    const parts = String(session.cwd || '').split(/[\\/]/).filter(Boolean)
    const folderName = parts.length ? parts[parts.length - 1] : session.cwd
    return folderName ? `${folderName} — cmd.exe` : 'cmd.exe'
}

function getTerminalTheme() {
    if (document.body.classList.contains('light-mode')) {
        return {
            background: '#f5f5f5',
            foreground: '#24292e',
            cursor: '#0969da',
            cursorAccent: '#f5f5f5',
            selectionBackground: 'rgba(9,105,218,0.25)',
            selectionForeground: '#24292e',
            black: '#24292e',
            red: '#cf222e',
            green: '#116329',
            yellow: '#9a6700',
            blue: '#0969da',
            magenta: '#8250df',
            cyan: '#0a7ea4',
            white: '#57606a',
            brightBlack: '#57606a',
            brightRed: '#a40e26',
            brightGreen: '#1a7f37',
            brightYellow: '#bf8700',
            brightBlue: '#218bff',
            brightMagenta: '#a475f9',
            brightCyan: '#3192aa',
            brightWhite: '#8c959f'
        }
    }

    const background = document.body.classList.contains('dark-blue-mode') ? '#202734' : '#0d1016'

    return {
        background,
        foreground: '#e6edf3',
        cursor: '#6cb6ff',
        cursorAccent: background,
        selectionBackground: 'rgba(108,182,255,0.35)',
        selectionForeground: '#e6edf3',
        black: '#596273',
        red: '#ff7b93',
        green: '#7ee2a8',
        yellow: '#f7d774',
        blue: '#6cb6ff',
        magenta: '#d2a8ff',
        cyan: '#5eead4',
        white: '#e6edf3',
        brightBlack: '#8b949e',
        brightRed: '#ffa198',
        brightGreen: '#a5f3b8',
        brightYellow: '#ffe066',
        brightBlue: '#4fc3f7',
        brightMagenta: '#ce93d8',
        brightCyan: '#4dd0e1',
        brightWhite: '#ffffff'
    }
}

let lastTerminalThemeKey = null

function updateTerminalThemes() {
    const themeKey = document.body.classList.contains('light-mode')
        ? 'light'
        : document.body.classList.contains('dark-blue-mode') ? 'dark-blue' : 'dark'

    if (themeKey === lastTerminalThemeKey) return
    lastTerminalThemeKey = themeKey

    const theme = getTerminalTheme()
    terminalSessions.forEach(session => {
        session.term.options.theme = theme
    })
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
    session.fitAddon.fit()
    session.term.focus()
}

async function createTerminalSession() {
    if (!window.dumbAPI || typeof Terminal === 'undefined' || typeof FitAddon === 'undefined') return null

    const contentEl = document.createElement('div')
    contentEl.className = 'terminal-session'
    contentEl.classList.add('active')
    terminalSessionsEl.appendChild(contentEl)

    const zoom = parseFloat(document.body.style.zoom) / 100 || 1
    if (document.fonts && document.fonts.load) await document.fonts.load((12 * zoom) + 'px Lilex').catch(() => {})

    const term = new Terminal({
        theme: getTerminalTheme(),
        fontFamily: "'Lilex', monospace",
        fontSize: 12 * zoom,
        lineHeight: 1.45,
        cursorBlink: true,
        scrollback: 1000,
        allowProposedApi: true
    })

    const fitAddon = new FitAddon.FitAddon()
    term.loadAddon(fitAddon)
    term.open(contentEl)
    fitAddon.fit()

    const cwd = typeof projectRootPath !== 'undefined' && projectRootPath ? projectRootPath : ''
    const created = await window.dumbAPI.createTerminal(cwd, term.cols, term.rows)

    if (!created) {
        term.dispose()
        contentEl.remove()
        closeTerminalPanelIfEmpty()
        return null
    }

    const session = {
        id: created.id,
        cwd: created.cwd || '',
        contentEl,
        term,
        fitAddon,
        resizeObserver: null
    }

    terminalSessions.set(session.id, session)

    term.onData((data) => {
        window.dumbAPI.writeTerminal(session.id, data)
    })

    term.onResize(({ cols, rows }) => {
        window.dumbAPI.resizeTerminal(session.id, cols, rows)
    })

    const resizeObserver = new ResizeObserver(() => {
        if (!contentEl.classList.contains('active')) return
        fitAddon.fit()
    })
    resizeObserver.observe(contentEl)
    session.resizeObserver = resizeObserver

    setActiveTerminalSession(session.id)

    if (document.fonts && document.fonts.ready) {
        document.fonts.ready.then(() => {
            if (terminalSessions.has(session.id)) fitAddon.fit()
        })
    }

    return session
}

async function closeTerminalSession(id) {
    const session = terminalSessions.get(id)
    if (!session) return

    const wasActive = activeTerminalId === id
    terminalSessions.delete(id)
    if (wasActive) activeTerminalId = null
    if (session.resizeObserver) session.resizeObserver.disconnect()
    session.term.dispose()
    session.contentEl.remove()

    if (window.dumbAPI) await window.dumbAPI.closeTerminal(id)

    closeTerminalPanelIfEmpty()

    if (wasActive) {
        const nextId = terminalSessions.keys().next().value
        if (nextId) setActiveTerminalSession(nextId)
        else renderTerminalTabs()
    } else {
        renderTerminalTabs()
    }
}

function closeTerminalPanelIfEmpty() {
    if (terminalSessions.size > 0) return

    terminalPanelOpen = false
    document.body.classList.toggle('terminal-open', false)
    terminalPanelEl.classList.toggle('active', false)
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

function syncTerminalPanelZoom() {
    const zoom = parseFloat(document.body.style.zoom) / 100 || 1
    const zoomChanged = zoom !== lastTerminalZoom
    lastTerminalZoom = zoom

    if (terminalPanelEl) {
        terminalPanelEl.style.zoom = String(1 / zoom)
        terminalPanelEl.style.setProperty('--terminal-scale', String(zoom))

        const visualWidth = document.body.classList.contains('no-filetree')
            ? window.innerWidth
            : window.innerWidth - Math.max(window.innerWidth * 0.12, 180 * zoom)
        terminalPanelEl.style.width = visualWidth + 'px'
    }

    updateTerminalThemes()

    if (!zoomChanged) return

    terminalSessions.forEach(session => {
        session.term.options.fontSize = 12 * zoom
        if (terminalPanelEl && terminalPanelEl.classList.contains('active') && session.contentEl.classList.contains('active')) {
            session.fitAddon.fit()
        }
    })
}

syncTerminalPanelZoom()
new MutationObserver(syncTerminalPanelZoom).observe(document.body, { attributes: true, attributeFilter: ['style', 'class'] })
window.addEventListener('resize', syncTerminalPanelZoom)

if (terminalNewTabEl) {
    terminalNewTabEl.addEventListener('click', () => createTerminalSession())
}

if (window.dumbAPI) {
    window.dumbAPI.onTerminalData((payload) => {
        const session = terminalSessions.get(payload.id)
        if (session) session.term.write(payload.text)
    })

    window.dumbAPI.onTerminalExit((id) => {
        closeTerminalSession(id)
    })
}
