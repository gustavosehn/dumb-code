const tabbarEl = document.getElementById("tabbar")
const filenameLabel = document.getElementById("filename-label")
const cover = document.getElementById("tab-border-cover")
const codeEditor = document.getElementById("codeEditor")
const welcomePage = document.getElementById("welcomePage")
const filenameBar = document.getElementById("filename")

const openTabs = []
const savedContents = {}
let activeTab = null
let untitledCounter = 0

async function openFile(name, path, content) {
    path = path || name
    const existing = openTabs.find(t => t.path === path)
    if (existing) {
        setActiveTab(existing)
        return
    }

    const tab = { name, path, unsaved: false, media: getMediaKind(path) }
    openTabs.push(tab)

    if (tab.media) {
        fileStore[path] = ''
        savedContents[path] = ''
        renderTabs()
        setActiveTab(tab)
        return
    }

    if (content === undefined) {
        content = ''
        if (window.dumbAPI && !String(path).startsWith('untitled:')) {
            const diskContent = await window.dumbAPI.readFile(path)
            content = diskContent === null ? '' : diskContent
        }
    }

    fileStore[path] = content
    savedContents[path] = content
    renderTabs()
    setActiveTab(tab)
}

function closeTabByPath(path) {
    const tab = openTabs.find(t => t.path === path)
    if (tab) closeTab(tab)
}

function renameTabIfOpen(oldPath, newName, newPath) {
    const tab = openTabs.find(t => t.path === oldPath)
    if (!tab) return
    tab.name = newName
    tab.path = newPath
    if (activeTab === tab && typeof activeFilePath !== "undefined") {
        activeFilePath = newPath
    }
    renderTabs()
}

function basenameOf(filePath) {
    const parts = String(filePath).split(/[\\/]/)
    return parts[parts.length - 1] || filePath
}

function dirnameOf(filePath) {
    const normalized = String(filePath).replace(/\//g, '\\')
    const index = normalized.lastIndexOf('\\')
    return index >= 0 ? normalized.substring(0, index) : normalized
}

function joinPath(parentPath, name) {
    return parentPath.endsWith('\\') || parentPath.endsWith('/') ? parentPath + name : parentPath + '\\' + name
}

function normalizePath(filePath) {
    return String(filePath).replace(/\//g, '\\').toLowerCase()
}

function isPathInside(filePath, folderPath) {
    if (!filePath || !folderPath) return false
    const normalizedFilePath = normalizePath(filePath)
    const normalizedFolderPath = normalizePath(folderPath).replace(/\\+$/, '')
    return normalizedFilePath === normalizedFolderPath || normalizedFilePath.startsWith(normalizedFolderPath + '\\')
}

function remapTabPaths(oldPath, newPath) {
    let activeRemapped = false

    openTabs.forEach(tab => {
        if (!tab.path || !isPathInside(tab.path, oldPath)) return

        const mappedPath = newPath + tab.path.slice(oldPath.length)

        if (Object.prototype.hasOwnProperty.call(fileStore, tab.path)) {
            fileStore[mappedPath] = fileStore[tab.path]
            delete fileStore[tab.path]
        }

        if (Object.prototype.hasOwnProperty.call(savedContents, tab.path)) {
            savedContents[mappedPath] = savedContents[tab.path]
            delete savedContents[tab.path]
        }

        tab.path = mappedPath
        tab.name = basenameOf(mappedPath)
        tab.media = getMediaKind(mappedPath)
        if (tab === activeTab) activeRemapped = true
    })

    if (activeRemapped && activeTab) {
        if (typeof activeFilePath !== 'undefined') activeFilePath = activeTab.path
        filenameLabel.textContent = activeTab.name
    }

    renderTabs()
}

function createUntitledTab() {
    untitledCounter += 1
    openFile('untitled', 'untitled:' + untitledCounter, '')
}

async function saveTabFile(tab) {
    if (!window.dumbAPI || !tab || !tab.path || tab.media || String(tab.path).startsWith('untitled:')) return false

    const content = fileStore[tab.path] || ''
    const saved = await window.dumbAPI.writeFile(tab.path, content)
    if (!saved) return false

    savedContents[tab.path] = content
    tab.unsaved = false
    return true
}

async function saveProjectFiles() {
    if (!window.dumbAPI || typeof projectRootPath === 'undefined' || !projectRootPath) return

    for (const tab of [...openTabs]) {
        if (tab.path && isPathInside(tab.path, projectRootPath)) await saveTabFile(tab)
    }

    renderTabs()
}

async function saveUntitledTab(tab) {
    if (!window.dumbAPI || !tab) return

    const filePath = await window.dumbAPI.openSaveFileDialog('untitled')
    if (!filePath) return

    const content = fileStore[tab.path] || ''
    const saved = await window.dumbAPI.writeFile(filePath, content)
    if (!saved) return

    const oldPath = tab.path
    fileStore[filePath] = content
    delete fileStore[oldPath]
    delete savedContents[oldPath]
    savedContents[filePath] = content
    tab.path = filePath
    tab.name = basenameOf(filePath)
    tab.unsaved = false

    if (tab === activeTab) {
        if (typeof activeFilePath !== 'undefined') activeFilePath = filePath
        filenameLabel.textContent = tab.name
    }

    renderTabs()
}

async function saveActiveFile() {
    if (!window.dumbAPI) return

    if (!activeTab || activeTab.welcome) {
        await saveProjectFiles()
        return
    }

    if (activeTab.media) return

    if (activeTab.path && String(activeTab.path).startsWith('untitled:')) {
        await saveUntitledTab(activeTab)
        return
    }

    const currentProjectPath = typeof projectRootPath !== 'undefined' ? projectRootPath : null

    if (currentProjectPath && isPathInside(activeTab.path, currentProjectPath)) {
        await saveProjectFiles()
        return
    }

    await saveProjectFiles()
    await saveTabFile(activeTab)
    renderTabs()
}

function closeTab(tab) {
    const idx = openTabs.indexOf(tab)
    openTabs.splice(idx, 1)

    if (activeTab === tab) {
        const next = openTabs[idx] || openTabs[idx - 1] || null
        if (!next) {
            if (!openTabs.find(t => t.welcome)) {
                openTabs.unshift(welcomeTab)
            }
            setActiveTab(welcomeTab)
        } else {
            setActiveTab(next)
        }
    } else {
        renderTabs()
    }
}

function setActiveTab(tab) {
    activeTab = tab
    filenameLabel.textContent = tab && !tab.welcome ? tab.name : ""
    if (typeof invalidateSyntaxBreadcrumb === "function") invalidateSyntaxBreadcrumb()

    if (!tab) {
        if (typeof hideMediaViewer === "function") hideMediaViewer()
        codeEditor.style.display = "none"
        filenameBar.style.display = "none"
        welcomePage.classList.remove("active")
    } else if (tab.welcome) {
        if (typeof hideMediaViewer === "function") hideMediaViewer()
        codeEditor.style.display = "none"
        filenameBar.style.display = "none"
        welcomePage.style.top = "73px"
        welcomePage.style.height = "calc(100vh - 86px)"
        welcomePage.classList.add("active")
    } else {
        codeEditor.style.display = "block"
        filenameBar.style.display = "block"
        welcomePage.style.top = "137px"
        welcomePage.style.height = "calc(100vh - 150px)"
        welcomePage.classList.remove("active")

        if (tab.media) {
            if (typeof view !== "undefined" && view.dom) view.dom.style.display = "none"
            if (typeof showMediaTab === "function") showMediaTab(tab)
        } else {
            if (typeof hideMediaViewer === "function") hideMediaViewer()

            if (typeof view !== "undefined" && typeof fileStore !== "undefined" && tab.path) {
                view.dom.style.display = ""
                activeFilePath = tab.path
                let content = fileStore[tab.path] || ""
                if (typeof DumbSyntax !== "undefined" && DumbSyntax.spacesToTabs) {
                    content = DumbSyntax.spacesToTabs(content)
                    fileStore[tab.path] = content
                }
                view.dispatch({
                    changes: { from: 0, to: view.state.doc.length, insert: content }
                })
            }
        }
    }

    renderTabs()
}

function renderTabs() {
    tabbarEl.innerHTML = ""
    openTabs.forEach(tab => {
        const el = document.createElement("div")
        el.className = "tab" + (tab === activeTab ? " active" : "")

        const name = document.createElement("span")
        name.className = "tab-name"
        name.textContent = tab.name

        const closeBtn = document.createElement("button")
        closeBtn.className = "tab-close"
        closeBtn.textContent = "×"
        if (tab.welcome && openTabs.length === 1) {
            closeBtn.style.display = "none"
        }
        closeBtn.addEventListener("click", (e) => {
            e.stopPropagation()
            closeTab(tab)
        })

        if (tab.unsaved) {
            const dot = document.createElement("div")
            dot.className = "tab-dot"
            el.appendChild(dot)
        }

        el.appendChild(name)
        el.appendChild(closeBtn)

        el.addEventListener("click", () => setActiveTab(tab))

        tabbarEl.appendChild(el)
    })

    if (activeTab) {
        const activeEl = tabbarEl.querySelector(".tab.active")
        const rect = activeEl.getBoundingClientRect()
        const wrapperRect = tabbarEl.parentElement.getBoundingClientRect()
        const zoom = parseFloat(document.body.style.zoom) / 100 || 1
        cover.style.display = "block"
        cover.style.left = ((rect.left - wrapperRect.left) / zoom) + "px"
        cover.style.width = (rect.width / zoom) + "px"
    } else {
        cover.style.display = "none"
    }
}

const welcomeTab = { name: "Welcome", welcome: true, unsaved: false }
openTabs.push(welcomeTab)
renderTabs()
setActiveTab(welcomeTab)
