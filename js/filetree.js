const fileStore = {}

const treeData = {
    name: "root",
    type: "folder",
    open: true,
    children: [
        {
            name: "folder",
            type: "folder",
            open: false,
            children: [
                { name: "Main.c", type: "file" }
            ]
        },
        { name: "File.js", type: "file" }
    ]
}

fileStore["File.js"] = ""
fileStore["folder/Main.c"] = ""

const INDENT = 16

function sortChildren(children) {
    return [...children].sort((a, b) => {
        if (a.type !== b.type) return a.type === "folder" ? -1 : 1
        return a.name.localeCompare(b.name)
    })
}

function getNodePath(node, root, currentPath) {
    if (node === root) return currentPath
    if (root.type === "folder" && root.children) {
        for (const child of root.children) {
            const childPath = currentPath ? currentPath + "/" + child.name : child.name
            if (child === node) return childPath
            const found = getNodePath(node, child, childPath)
            if (found !== null) return found
        }
    }
    return null
}

function nodePath(node) {
    return getNodePath(node, treeData, "")
}

function getAllDescendantPaths(node, basePath) {
    const paths = []
    if (node.type === "folder" && node.children) {
        for (const child of node.children) {
            const childPath = basePath ? basePath + "/" + child.name : child.name
            if (child.type === "file") {
                paths.push(childPath)
            } else {
                paths.push(...getAllDescendantPaths(child, childPath))
            }
        }
    }
    return paths
}

function findParent(node, root, parent) {
    if (!root.children) return null
    for (const child of root.children) {
        if (child === node) return { parent: root, parentEl: parent }
        const found = findParent(node, child, root)
        if (found) return found
    }
    return null
}

let clipboard = null
let contextTargetNode = null
let contextTargetParent = null
let renameActive = false

const filetreeEl = document.getElementById("filetree")

function renderTree(container, nodes, depth) {
    sortChildren(nodes).forEach((node) => {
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

        const icon = document.createElement("img")
        icon.className = "tree-icon" + (node.type === "folder" ? " folder" : "")

        if (node.type === "folder") {
            icon.src = node.open ? "img/folder-open.svg" : "img/folder.svg"
        } else {
            icon.src = "img/text-align-start.svg"
        }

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
            if (!node.open) childContainer.style.display = "none"
            container.appendChild(childContainer)

            if (node.children) renderTree(childContainer, node.children, depth + 1)

            row.addEventListener("click", (e) => {
                if (renameActive) return
                node.open = !node.open
                icon.src = node.open ? "img/folder-open.svg" : "img/folder.svg"
                childContainer.style.display = node.open ? "block" : "none"
            })

        } else {
            row.addEventListener("click", () => {
                if (renameActive) return
                const path = nodePath(node)
                openFile(node.name, path)
                document.querySelectorAll(".tree-row").forEach(r => r.classList.remove("active"))
                row.classList.add("active")
            })
        }
    })
}

function rerender() {
    filetreeEl.innerHTML = ""
    renderTree(filetreeEl, [treeData], 0)
}

function startRename(row, node, label) {
    if (renameActive) return
    renameActive = true

    const oldName = node.name
    const input = createInlineInput(oldName)

    label.style.display = "none"
    row.querySelector(".tree-row-inner").appendChild(input.wrapper)
    input.focus()

    input.onConfirm = (newName) => {
        renameActive = false
        if (!newName || newName === oldName) {
            label.style.display = ""
            input.wrapper.remove()
            return
        }

        const oldPath = nodePath(node)

        if (node.type === "file") {
            const content = fileStore[oldPath] || ""
            delete fileStore[oldPath]
            node.name = newName
            const newPath = nodePath(node)
            fileStore[newPath] = content
            renameTabIfOpen(oldPath, newName, newPath)
        } else {
            const descendants = getAllDescendantPaths(node, oldPath)
            const savedContents = {}
            descendants.forEach(p => { savedContents[p] = fileStore[p] || ""; delete fileStore[p] })
            node.name = newName
            const newBase = nodePath(node)
            descendants.forEach(p => {
                const rel = p.slice(oldPath.length + 1)
                fileStore[newBase + "/" + rel] = savedContents[p]
            })
        }

        rerender()
    }

    input.onCancel = () => {
        renameActive = false
        label.style.display = ""
        input.wrapper.remove()
    }
}

function createInlineInput(initialValue) {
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

        fakeCursor.style.left = (inputLeft + inputLeftOffset + mirrorWidth) + "px"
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

    inp.addEventListener("blur", () => {
        setTimeout(() => {
            if (renameActive) obj.onCancel && obj.onCancel()
        }, 100)
    })

    return obj
}

function startNewFile(parentNode) {
    if (renameActive) return
    renameActive = true

    parentNode.open = true
    rerender()

    const parentPath = nodePath(parentNode)
    const childContainer = findChildContainer(parentNode)
    if (!childContainer) { renameActive = false; return }

    const depth = getNodeDepth(parentNode)
    const placeholderRow = document.createElement("div")
    placeholderRow.className = "tree-row"
    placeholderRow.style.paddingLeft = ((depth + 1) * INDENT + 8) + "px"

    const inner = document.createElement("div")
    inner.className = "tree-row-inner"

    const icon = document.createElement("img")
    icon.className = "tree-icon"
    icon.src = "img/text-align-start.svg"

    const input = createInlineInput("")
    inner.appendChild(icon)
    inner.appendChild(input.wrapper)
    placeholderRow.appendChild(inner)
    childContainer.insertBefore(placeholderRow, childContainer.firstChild)
    input.focus()

    input.onConfirm = (name) => {
        renameActive = false
        placeholderRow.remove()
        if (!name) return
        const newNode = { name, type: "file" }
        if (!parentNode.children) parentNode.children = []
        parentNode.children.push(newNode)
        const newPath = parentPath ? parentPath + "/" + name : name
        fileStore[newPath] = ""
        rerender()
        openFile(name, newPath)
    }

    input.onCancel = () => {
        renameActive = false
        placeholderRow.remove()
    }
}

function startNewFolder(parentNode) {
    if (renameActive) return
    renameActive = true

    parentNode.open = true
    rerender()

    const childContainer = findChildContainer(parentNode)
    if (!childContainer) { renameActive = false; return }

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

    input.onConfirm = (name) => {
        renameActive = false
        placeholderRow.remove()
        if (!name) return
        const newNode = { name, type: "folder", open: false, children: [] }
        if (!parentNode.children) parentNode.children = []
        parentNode.children.push(newNode)
        rerender()
    }

    input.onCancel = () => {
        renameActive = false
        placeholderRow.remove()
    }
}

function findChildContainer(node) {
    const rows = filetreeEl.querySelectorAll(".tree-row")
    for (const row of rows) {
        if (row._node === node) {
            return row.nextElementSibling
        }
    }
    return null
}

function getNodeDepth(node, root, depth) {
    root = root || treeData
    depth = depth || 0
    if (node === root) return depth
    if (root.children) {
        for (const child of root.children) {
            const found = getNodeDepth(node, child, depth + 1)
            if (found !== -1) return found
        }
    }
    return -1
}

function deleteNode(node) {
    const path = nodePath(node)

    if (node.type === "file") {
        delete fileStore[path]
        closeTabByPath(path)
    } else {
        const descendants = getAllDescendantPaths(node, path)
        descendants.forEach(p => { delete fileStore[p]; closeTabByPath(p) })
    }

    removeNodeFromTree(node, treeData)
    rerender()
}

function removeNodeFromTree(node, root) {
    if (!root.children) return false
    const idx = root.children.indexOf(node)
    if (idx !== -1) { root.children.splice(idx, 1); return true }
    return root.children.some(child => removeNodeFromTree(node, child))
}

function setExpandAll(node, state) {
    if (node.type === "folder") {
        node.open = state
        if (node.children) node.children.forEach(c => setExpandAll(c, state))
    }
}

rerender()