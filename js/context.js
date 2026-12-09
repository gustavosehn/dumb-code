const treeCtx = document.querySelector('.tree-context')
const filetree = document.querySelector('.filetree')

const ctxButtons = treeCtx.querySelectorAll('button')
const [btnNewFile, btnNewFolder, btnReveal, btnTerminal, btnCut, btnCopy, btnPaste, btnExpand, btnCollapse, btnRename, btnDelete] = ctxButtons

function showContext(x, y, node, parent) {
    contextTargetNode = node
    contextTargetParent = parent

    const isRoot = node === treeData
    const isFile = node && node.type === "file"
    const isFolder = node && node.type === "folder"

    btnRename.style.display = (node && !isRoot) ? "" : "none"
    btnDelete.style.display = (node && !isRoot) ? "" : "none"
    btnCut.style.display = (node && !isRoot) ? "" : "none"
    btnCopy.style.display = (node && !isRoot) ? "" : "none"
    btnPaste.style.display = isFolder ? "" : "none"
    btnPaste.disabled = clipboard === null

    const zoom = parseFloat(document.body.style.zoom) / 100 || 1
    treeCtx.style.transform = `scale(${1 / zoom})`
    treeCtx.style.transformOrigin = 'top left'
    treeCtx.style.display = 'block'
    treeCtx.style.left = (x / zoom) + 'px'
    treeCtx.style.top = (y / zoom) + 'px'
}

filetree.addEventListener('contextmenu', (e) => {
    e.preventDefault()

    let targetNode = treeData
    let targetParent = null

    let el = e.target
    while (el && el !== filetree) {
        if (el._node) {
            targetNode = el._node
            const pResult = findParentNode(targetNode)
            targetParent = pResult ? pResult.parent : null
            break
        }
        if (el.classList && el.classList.contains('tree-row') && el._node) {
            targetNode = el._node
            const pResult = findParentNode(targetNode)
            targetParent = pResult ? pResult.parent : null
            break
        }
        el = el.parentElement
    }

    showContext(e.clientX, e.clientY, targetNode, targetParent)
})

function findParentNode(node) {
    return findParentIn(node, treeData, null)
}

function findParentIn(node, root, parent) {
    if (root === node) return { parent }
    if (root.children) {
        for (const child of root.children) {
            const found = findParentIn(node, child, root)
            if (found) return found
        }
    }
    return null
}

document.addEventListener('click', (e) => {
    if (!treeCtx.contains(e.target)) {
        treeCtx.style.display = 'none'
    }
})

btnNewFile.addEventListener('click', () => {
    treeCtx.style.display = 'none'
    const target = contextTargetNode
    const folder = target && target.type === "folder" ? target : treeData
    startNewFile(folder)
})

btnNewFolder.addEventListener('click', () => {
    treeCtx.style.display = 'none'
    const target = contextTargetNode
    const folder = target && target.type === "folder" ? target : treeData
    startNewFolder(folder)
})

btnReveal.addEventListener('click', () => {
    treeCtx.style.display = 'none'
})

btnTerminal.addEventListener('click', () => {
    treeCtx.style.display = 'none'
})

btnCut.addEventListener('click', () => {
    treeCtx.style.display = 'none'
    if (!contextTargetNode || contextTargetNode === treeData) return
    clipboard = { node: contextTargetNode, parent: contextTargetParent, mode: 'cut' }
})

btnCopy.addEventListener('click', () => {
    treeCtx.style.display = 'none'
    if (!contextTargetNode || contextTargetNode === treeData) return
    clipboard = { node: contextTargetNode, parent: contextTargetParent, mode: 'copy' }
})

btnPaste.addEventListener('click', () => {
    treeCtx.style.display = 'none'
    if (!clipboard) return
    const dest = contextTargetNode && contextTargetNode.type === "folder" ? contextTargetNode : treeData

    function cloneNode(node) {
        if (node.type === "file") return { name: node.name, type: "file" }
        return { name: node.name, type: "folder", open: false, children: (node.children || []).map(cloneNode) }
    }

    function copyFileStoreContents(srcNode, srcBasePath, dstBasePath) {
        if (srcNode.type === "file") {
            fileStore[dstBasePath] = fileStore[srcBasePath] || ""
        } else if (srcNode.children) {
            srcNode.children.forEach(child => {
                copyFileStoreContents(child, srcBasePath + "/" + child.name, dstBasePath + "/" + child.name)
            })
        }
    }

    const srcPath = nodePath(clipboard.node)

    if (clipboard.mode === 'cut') {
        removeNodeFromTree(clipboard.node, treeData)

        const descendants = clipboard.node.type === "file"
            ? [srcPath]
            : getAllDescendantPaths(clipboard.node, srcPath)

        const saved = {}
        descendants.forEach(p => { saved[p] = fileStore[p] || ""; delete fileStore[p] })

        if (!dest.children) dest.children = []
        dest.children.push(clipboard.node)
        dest.open = true

        const newBase = nodePath(clipboard.node)
        if (clipboard.node.type === "file") {
            fileStore[newBase] = saved[srcPath] || ""
        } else {
            descendants.forEach(p => {
                const rel = p.slice(srcPath.length)
                fileStore[newBase + rel] = saved[p]
            })
        }

        clipboard = null
    } else {
        const cloned = cloneNode(clipboard.node)
        if (!dest.children) dest.children = []
        dest.children.push(cloned)
        dest.open = true

        const dstPath = nodePath(cloned)
        if (cloned.type === "file") {
            fileStore[dstPath] = fileStore[srcPath] || ""
        } else {
            copyFileStoreContents(clipboard.node, srcPath, dstPath)
        }
    }

    rerender()
})

btnExpand.addEventListener('click', () => {
    treeCtx.style.display = 'none'
    setExpandAll(treeData, true)
    rerender()
})

btnCollapse.addEventListener('click', () => {
    treeCtx.style.display = 'none'
    treeData.open = true
    if (treeData.children) treeData.children.forEach(c => setExpandAll(c, false))
    rerender()
})

btnRename.addEventListener('click', () => {
    treeCtx.style.display = 'none'
    if (!contextTargetNode || contextTargetNode === treeData) return
    const rows = filetree.querySelectorAll('.tree-row')
    for (const row of rows) {
        if (row._node === contextTargetNode) {
            const label = row.querySelector('.tree-label')
            startRename(row, contextTargetNode, label)
            break
        }
    }
})

btnDelete.addEventListener('click', () => {
    treeCtx.style.display = 'none'
    if (!contextTargetNode || contextTargetNode === treeData) return
    deleteNode(contextTargetNode)
})
