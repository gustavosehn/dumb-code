const fileStore = {}

const INDENT = 16

let projectRootPath = null
let projectPanelVisible = true
let hiddenFilesVisible = true
let treeData = null
let lastTreeJson = ""
const expandedPaths = new Set()

let clipboard = null
let contextTargetNode = null
let contextTargetParent = null
let renameActive = false

const filetreeEl = document.getElementById("filetree")

function sortChildren(children) {
    return [...children].sort((a, b) => {
        if (a.type !== b.type) return a.type === "folder" ? -1 : 1
        return a.name.localeCompare(b.name)
    })
}

function nodePath(node) {
    return node ? node.path : null
}

function languageForTreePath(filePath) {
    if (!window.DumbSyntax || typeof window.DumbSyntax.languageForPath !== "function") return null
    return window.DumbSyntax.languageForPath(filePath)
}

function createTreeIconElement(language) {
    if (language && language.icon && language.icon.image) {
        const icon = document.createElement("img")
        icon.className = "tree-icon tree-lang-image"
        icon.src = language.icon.image
        return icon
    }

    if (language && language.icon && language.icon.glyph) {
        const icon = document.createElement("span")
        icon.className = "tree-icon tree-lang-glyph"
        icon.textContent = language.icon.glyph
        return icon
    }

    const icon = document.createElement("img")
    icon.className = "tree-icon"
    icon.src = "img/text-align-start.svg"
    return icon
}

function createTreeIconForNode(node) {
    if (node.type === "folder") {
        const icon = document.createElement("img")
        icon.className = "tree-icon folder"
        icon.src = expandedPaths.has(node.path) ? "img/folder-open.svg" : "img/folder.svg"
        return icon
    }

    return createTreeIconElement(languageForTreePath(node.path))
}

function getAllDescendantPaths(node) {
    const paths = []
    if (!node) return paths
    if (node.type === "file") {
        paths.push(node.path)
    } else if (node.children) {
        node.children.forEach(child => {
            paths.push(...getAllDescendantPaths(child))
        })
    }
    return paths
}

function applyFiletreeVisibility() {
    document.body.classList.toggle('no-filetree', !projectRootPath || !projectPanelVisible)
}

function renderTree(container, nodes, depth) {
    sortChildren(nodes).forEach((node) => {
        if (!hiddenFilesVisible && depth > 0 && node.name.startsWith('.')) return

        const row = document.createElement("div")
        row.className = "tree-row"
        row.style.paddingLeft = (depth * INDENT + 8) + "px"
        row._node = node

        for (let d = 0; d < depth; d++) {
            const guide = document.createElement("div")
            guide.className = "indent-guide"
            guide.style.left = (d * INDENT + 8 + 7) + "px"
            row.appendChild(guide)
        }

        const inner = document.createElement("div")
        inner.className = "tree-row-inner"

        const isOpen = expandedPaths.has(node.path)
        const icon = createTreeIconForNode(node)

        const label = document.createElement("span")
        label.className = "tree-label"
        if (depth === 0) label.classList.add("tree-root")
        label.textContent = node.name

        inner.appendChild(icon)
        inner.appendChild(label)
        row.appendChild(inner)
        container.appendChild(row)

        if (node.type === "folder") {
            const childContainer = document.createElement("div")
            childContainer.className = "tree-children"
            if (!isOpen) childContainer.style.display = "none"
            container.appendChild(childContainer)

            if (node.children) renderTree(childContainer, node.children, depth + 1)

            row.addEventListener("click", async (e) => {
                if (renameActive) return
                const open = !expandedPaths.has(node.path)
                if (open) expandedPaths.add(node.path)
                else expandedPaths.delete(node.path)

                if (open && !node.childrenLoaded) {
                    await loadFolderNode(node)
                    renderScannedTree()
                    return
                }

                icon.src = open ? "img/folder-open.svg" : "img/folder.svg"
                childContainer.style.display = open ? "block" : "none"
            })

        } else {
            row.addEventListener("click", () => {
                if (renameActive) return
                openFile(node.name, node.path)
                document.querySelectorAll(".tree-row").forEach(r => r.classList.remove("active"))
                row.classList.add("active")
            })
        }
    })
}

function renderScannedTree() {
    const scrollTop = filetreeEl.scrollTop
    filetreeEl.innerHTML = ""
    if (treeData) renderTree(filetreeEl, [treeData], 0)
    filetreeEl.scrollTop = scrollTop

    if (typeof activeTab !== "undefined" && activeTab && activeTab.path) {
        const activeRow = [...filetreeEl.querySelectorAll(".tree-row")].find(r => r._node && r._node.path === activeTab.path)
        if (activeRow) activeRow.classList.add("active")
    }
}

async function refreshTree(force = false) {
    if (!projectRootPath || !window.dumbAPI) {
        treeData = null
        lastTreeJson = ""
        filetreeEl.innerHTML = ""
        applyFiletreeVisibility()
        return
    }

    const existingByPath = new Map()
    const collectExisting = (node) => {
        if (!node) return
        existingByPath.set(node.path, node)
        const children = node.children || []
        children.forEach(collectExisting)
    }
    collectExisting(treeData)

    const loadedFolderPaths = [...existingByPath.values()]
        .filter(node => node.type === 'folder' && node.childrenLoaded)
        .map(node => node.path)
    if (loadedFolderPaths.length === 0) loadedFolderPaths.push(projectRootPath)

    const scannedByPath = new Map()
    await Promise.all(loadedFolderPaths.map(async (folderPath) => {
        const scanned = await window.dumbAPI.scanFolder(folderPath)
        if (scanned) scannedByPath.set(folderPath, scanned)
    }))

    if (!scannedByPath.has(projectRootPath)) {
        treeData = null
        lastTreeJson = ""
        filetreeEl.innerHTML = ""
        return
    }

    if (renameActive) return

    let mergedRoot = null
    for (const scanned of scannedByPath.values()) {
        const target = existingByPath.get(scanned.path) || scanned
        target.children = (scanned.children || []).map(child => {
            const existingChild = existingByPath.get(child.path)
            return existingChild && existingChild.type === child.type ? existingChild : child
        })
        target.childrenLoaded = true
        if (scanned.path === projectRootPath) mergedRoot = target
    }

    if (!mergedRoot) return

    const mergedJson = JSON.stringify(mergedRoot)
    if (!force && mergedJson === lastTreeJson) return

    treeData = mergedRoot
    lastTreeJson = mergedJson
    expandedPaths.add(treeData.path)
    renderScannedTree()
}

function findNodeByPath(filePath, node) {
    const currentNode = node || treeData
    if (!currentNode) return null
    if (currentNode.path === filePath) return currentNode

    const children = currentNode.children || []
    for (const child of children) {
        const found = findNodeByPath(filePath, child)
        if (found) return found
    }

    return null
}

async function loadFolderNode(node) {
    if (!node || node.type !== 'folder') return node

    const target = findNodeByPath(node.path) || node
    if (target.childrenLoaded) return target

    const scanned = window.dumbAPI ? await window.dumbAPI.scanFolder(target.path) : null
    if (scanned) {
        target.children = scanned.children
        target.childrenLoaded = true
    }

    return target
}

async function expandAllFolders(node) {
    if (!node || node.type !== 'folder') return

    expandedPaths.add(node.path)
    await loadFolderNode(node)

    const children = node.children || []
    for (const child of children) await expandAllFolders(child)
}

function remapNodePathPrefix(node, oldPath, newPath) {
    if (!node) return

    node.path = newPath + node.path.slice(oldPath.length)
    const children = node.children || []
    children.forEach(child => remapNodePathPrefix(child, oldPath, newPath))
}

async function loadExpandedFolders() {
    for (let pass = 0; pass < expandedPaths.size; pass++) {
        let loadedAny = false

        for (const expandedPath of expandedPaths) {
            const expandedNode = findNodeByPath(expandedPath)
            if (expandedNode && !expandedNode.childrenLoaded) {
                await loadFolderNode(expandedNode)
                loadedAny = true
            }
        }

        if (!loadedAny) break
    }

    renderScannedTree()
}

function remapExpandedPaths(oldPath, newPath) {
    for (const expandedPath of [...expandedPaths]) {
        if (!isPathInside(expandedPath, oldPath)) continue
        expandedPaths.delete(expandedPath)
        expandedPaths.add(newPath + expandedPath.slice(oldPath.length))
    }
}

async function openProjectPath(folderPath) {
    projectRootPath = folderPath
    expandedPaths.clear()
    expandedPaths.add(folderPath)
    projectPanelVisible = true
    applyFiletreeVisibility()

    if (window.dumbAPI) await window.dumbAPI.setProjectPath(folderPath)
    await refreshTree(true)
}

async function openFolderFromDialog() {
    if (!window.dumbAPI) return

    const folderPath = await window.dumbAPI.openFolderDialog()
    if (!folderPath) return

    await openProjectPath(folderPath)
}

async function openFileFromDialog() {
    if (!window.dumbAPI) return

    const filePath = await window.dumbAPI.openFileDialog()
    if (!filePath) return

    if (getMediaKind(filePath)) {
        openFile(basenameOf(filePath), filePath)
        return
    }

    const content = await window.dumbAPI.readFile(filePath)
    openFile(basenameOf(filePath), filePath, content === null ? "" : content)
}

function closeProject() {
    projectRootPath = null
    treeData = null
    lastTreeJson = ""
    expandedPaths.clear()
    filetreeEl.innerHTML = ""
    applyFiletreeVisibility()

    if (window.dumbAPI) window.dumbAPI.setProjectPath(null)
}

function toggleProjectPanel() {
    if (!projectRootPath) return
    projectPanelVisible = !projectPanelVisible
    applyFiletreeVisibility()
}

function toggleHiddenFiles() {
    hiddenFilesVisible = !hiddenFilesVisible
    renderScannedTree()
}

window.addEventListener('keydown', (e) => {
    if (!e.ctrlKey || e.shiftKey || e.altKey || (e.key !== 'h' && e.key !== 'H')) return
    if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')) return

    e.preventDefault()
    toggleHiddenFiles()
})

async function saveAsProject() {
    if (!window.dumbAPI || !projectRootPath) return

    const destinationPath = await window.dumbAPI.openCreateFolderDialog()
    if (!destinationPath) return
    if (isPathInside(destinationPath, projectRootPath)) return

    const copied = await window.dumbAPI.copyFolderContents(projectRootPath, destinationPath)
    if (!copied) return

    const oldRootPath = projectRootPath
    remapExpandedPaths(oldRootPath, destinationPath)
    remapTabPaths(oldRootPath, destinationPath)
    projectRootPath = destinationPath
    projectPanelVisible = true
    applyFiletreeVisibility()
    await window.dumbAPI.setProjectPath(destinationPath)
    treeData = null
    lastTreeJson = ""
    await refreshTree(true)
    await loadExpandedFolders()
}

function startRename(row, node, label) {
    if (renameActive) return
    renameActive = true

    const oldName = node.name
    let iconEl = row.querySelector(".tree-row-inner .tree-icon")
    const input = createInlineInput(oldName, (value) => {
        if (node.type === "folder" || !iconEl) return
        const nextIcon = createTreeIconElement(languageForTreePath(value.trim()))
        iconEl.replaceWith(nextIcon)
        iconEl = nextIcon
    })

    label.style.display = "none"
    row.querySelector(".tree-row-inner").appendChild(input.wrapper)
    input.focus()

    input.onConfirm = async (newName) => {
        renameActive = false
        if (!newName || newName === oldName) {
            label.style.display = ""
            input.wrapper.remove()
            return
        }

        const oldPath = node.path
        const newPath = joinPath(dirnameOf(oldPath), newName)
        const renamed = window.dumbAPI ? await window.dumbAPI.renamePath(oldPath, newPath) : false
        input.wrapper.remove()

        if (!renamed) {
            await refreshTree(true)
            return
        }

        remapNodePathPrefix(node, oldPath, newPath)
        remapExpandedPaths(oldPath, newPath)
        remapTabPaths(oldPath, newPath)
        await refreshTree(true)
    }

    input.onCancel = () => {
        renameActive = false
        label.style.display = ""
        input.wrapper.remove()
    }
}

function createInlineInput(initialValue, onInput) {
    const wrapper = document.createElement("div")
    wrapper.className = "tree-inline-input-wrapper"

    const inp = document.createElement("input")
    inp.type = "text"
    inp.className = "tree-inline-input"
    inp.value = initialValue || ""
    wrapper.appendChild(inp)

    const fakeCursor = document.createElement("div")
    fakeCursor.className = "fake-cursor"
    wrapper.appendChild(fakeCursor)

    const mirror = document.createElement("span")
    mirror.style.cssText = "position:absolute;visibility:hidden;white-space:pre;pointer-events:none;"
    wrapper.appendChild(mirror)

    let fakeCursorAttached = false

    function updateFakeCursor() {
        if (!document.contains(wrapper)) {
            if (!fakeCursorAttached) requestAnimationFrame(updateFakeCursor)
            return
        }
        fakeCursorAttached = true

        const zoom = parseFloat(document.body.style.zoom) / 100 || 1
        const caretPosition = (inp.selectionDirection === "backward" ? inp.selectionStart : inp.selectionEnd) || 0
        const inputRect = inp.getBoundingClientRect()
        const wrapperRect = wrapper.getBoundingClientRect()
        const computedStyle = getComputedStyle(inp)

        mirror.textContent = inp.value.substring(0, caretPosition) || " "
        mirror.style.fontFamily = computedStyle.fontFamily
        mirror.style.fontSize = computedStyle.fontSize
        mirror.style.fontWeight = computedStyle.fontWeight
        mirror.style.fontStyle = computedStyle.fontStyle

        const mirrorRect = mirror.getBoundingClientRect()
        const mirrorWidth = caretPosition === 0 ? 0 : mirrorRect.width / zoom
        const inputHeight = inputRect.height / zoom
        const cursorHeight = inputHeight
        const inputTop = (inputRect.top - wrapperRect.top) / zoom
        const inputLeft = (inputRect.left - wrapperRect.left) / zoom
        const inputLeftOffset = (parseFloat(computedStyle.borderLeftWidth) + parseFloat(computedStyle.paddingLeft)) - inp.scrollLeft

        const cursorLeft = Math.round((inputLeft + inputLeftOffset + mirrorWidth) * zoom) / zoom
        fakeCursor.style.left = cursorLeft + "px"
        fakeCursor.style.top = (inputTop + ((inputHeight - cursorHeight) / 2)) + "px"
        fakeCursor.style.height = cursorHeight + "px"

        requestAnimationFrame(updateFakeCursor)
    }

    requestAnimationFrame(updateFakeCursor)

    const obj = { wrapper, focus: () => { inp.focus(); inp.select() }, onConfirm: null, onCancel: null }

    inp.addEventListener("keydown", (e) => {
        e.stopPropagation()
        if (e.key === "Enter") {
            const val = inp.value.trim()
            obj.onConfirm && obj.onConfirm(val)
        } else if (e.key === "Escape") {
            obj.onCancel && obj.onCancel()
        }
    })

    inp.addEventListener("input", () => {
        if (typeof onInput === "function") onInput(inp.value)
    })

    inp.addEventListener("blur", () => {
        setTimeout(() => {
            if (renameActive) obj.onCancel && obj.onCancel()
        }, 100)
    })

    return obj
}

async function startNewFile(parentNode) {
    if (renameActive && !document.querySelector(".tree-inline-input")) renameActive = false
    if (renameActive || !parentNode) return
    renameActive = true

    expandedPaths.add(parentNode.path)
    await loadFolderNode(parentNode)
    await refreshTree(true)

    const parentPath = parentNode.path
    const childContainer = findChildContainer(parentNode)
    if (!childContainer) { renameActive = false; return }

    childContainer.style.display = "block"
    const parentRow = [...filetreeEl.querySelectorAll(".tree-row")].find(row => row._node && row._node.path === parentNode.path)
    const parentIcon = parentRow ? parentRow.querySelector(".tree-icon") : null
    if (parentIcon && parentIcon.tagName === "IMG") parentIcon.src = "img/folder-open.svg"

    const depth = getNodeDepth(parentNode)
    const placeholderRow = document.createElement("div")
    placeholderRow.className = "tree-row"
    placeholderRow.style.paddingLeft = ((depth + 1) * INDENT + 8) + "px"

    const inner = document.createElement("div")
    inner.className = "tree-row-inner"

    let icon = createTreeIconElement(null)

    const input = createInlineInput("", (value) => {
        const nextIcon = createTreeIconElement(languageForTreePath(value.trim()))
        icon.replaceWith(nextIcon)
        icon = nextIcon
    })
    inner.appendChild(icon)
    inner.appendChild(input.wrapper)
    placeholderRow.appendChild(inner)
    childContainer.insertBefore(placeholderRow, childContainer.firstChild)
    input.focus()

    input.onConfirm = async (name) => {
        renameActive = false
        placeholderRow.remove()
        if (!name) return

        const newPath = joinPath(parentPath, name)
        const created = window.dumbAPI ? await window.dumbAPI.createFile(newPath) : false
        await refreshTree(true)
        if (created) openFile(name, newPath)
    }

    input.onCancel = () => {
        renameActive = false
        placeholderRow.remove()
    }
}

async function startNewFolder(parentNode) {
    if (renameActive && !document.querySelector(".tree-inline-input")) renameActive = false
    if (renameActive || !parentNode) return
    renameActive = true

    expandedPaths.add(parentNode.path)
    await loadFolderNode(parentNode)
    await refreshTree(true)

    const childContainer = findChildContainer(parentNode)
    if (!childContainer) { renameActive = false; return }

    childContainer.style.display = "block"
    const parentRow = [...filetreeEl.querySelectorAll(".tree-row")].find(row => row._node && row._node.path === parentNode.path)
    const parentIcon = parentRow ? parentRow.querySelector(".tree-icon") : null
    if (parentIcon && parentIcon.tagName === "IMG") parentIcon.src = "img/folder-open.svg"

    const depth = getNodeDepth(parentNode)
    const placeholderRow = document.createElement("div")
    placeholderRow.className = "tree-row"
    placeholderRow.style.paddingLeft = ((depth + 1) * INDENT + 8) + "px"

    const inner = document.createElement("div")
    inner.className = "tree-row-inner"

    const icon = document.createElement("img")
    icon.className = "tree-icon folder"
    icon.src = "img/folder.svg"

    const input = createInlineInput("")
    inner.appendChild(icon)
    inner.appendChild(input.wrapper)
    placeholderRow.appendChild(inner)
    childContainer.insertBefore(placeholderRow, childContainer.firstChild)
    input.focus()

    input.onConfirm = async (name) => {
        renameActive = false
        placeholderRow.remove()
        if (!name) return

        const newPath = joinPath(parentNode.path, name)
        if (window.dumbAPI) await window.dumbAPI.createFolder(newPath)
        await refreshTree(true)
    }

    input.onCancel = () => {
        renameActive = false
        placeholderRow.remove()
    }
}

function findChildContainer(node) {
    const rows = filetreeEl.querySelectorAll(".tree-row")
    for (const row of rows) {
        if (row._node && row._node.path === node.path) {
            return row.nextElementSibling
        }
    }
    return null
}

function getNodeDepth(node) {
    if (!node || !projectRootPath || !node.path || !isPathInside(node.path, projectRootPath)) return 0
    const relativePath = node.path.slice(projectRootPath.length).split(/[\\/]/).filter(Boolean)
    return relativePath.length
}

async function deleteNode(node) {
    if (!window.dumbAPI || !node || !node.path) return

    const confirmed = await window.dumbAPI.showDeleteConfirm(node.name, node.type === "folder")
    if (!confirmed) return

    const deleted = await window.dumbAPI.trashPath(node.path)
    if (!deleted) return

    const tabsToClose = openTabs.filter(tab => tab.path && isPathInside(tab.path, node.path))
    tabsToClose.forEach(tab => closeTab(tab))

    Object.keys(fileStore).forEach(path => {
        if (isPathInside(path, node.path)) delete fileStore[path]
    })
    Object.keys(savedContents).forEach(path => {
        if (isPathInside(path, node.path)) delete savedContents[path]
    })

    for (const expandedPath of [...expandedPaths]) {
        if (isPathInside(expandedPath, node.path)) expandedPaths.delete(expandedPath)
    }

    await refreshTree(true)
}

function setExpandAll(node, state) {
    if (!node || node.type !== "folder") return
    if (state) expandedPaths.add(node.path)
    else expandedPaths.delete(node.path)
    if (node.children) node.children.forEach(child => setExpandAll(child, state))
}

async function checkDiskChanges() {
    if (!window.dumbAPI) return

    if (projectRootPath) await refreshTree()

    for (const tab of [...openTabs]) {
        if (!tab.path || tab.media || String(tab.path).startsWith('untitled:') || tab.unsaved) continue

        const diskContent = await window.dumbAPI.readFile(tab.path)
        if (diskContent === null || diskContent === savedContents[tab.path]) continue

        const isActive = tab === activeTab
        const selectionHead = isActive && typeof view !== "undefined" ? view.state.selection.main.head : 0

        fileStore[tab.path] = diskContent
        savedContents[tab.path] = diskContent

        if (isActive && typeof view !== "undefined") {
            view.dispatch({
                changes: { from: 0, to: view.state.doc.length, insert: diskContent },
                selection: { anchor: Math.min(selectionHead, diskContent.length) }
            })
        }
    }
}

setInterval(checkDiskChanges, 1000)

async function loadInitialProject() {
    applyFiletreeVisibility()

    if (!window.dumbAPI) return

    const savedProjectPath = await window.dumbAPI.getProjectPath()
    if (!savedProjectPath) return

    projectRootPath = savedProjectPath
    expandedPaths.add(savedProjectPath)
    projectPanelVisible = true
    applyFiletreeVisibility()
    await refreshTree(true)
}

window.addEventListener('dumb-language-registered', () => {
    if (!renameActive && treeData) renderScannedTree()
})

loadInitialProject()

document.querySelectorAll('.welcome-btn').forEach(button => {
    button.addEventListener('click', () => {
        const text = button.textContent.trim()
        if (text === 'New File') createUntitledTab()
        else if (text === 'Open File') openFileFromDialog()
        else if (text === 'Open Folder') openFolderFromDialog()
    })
})
