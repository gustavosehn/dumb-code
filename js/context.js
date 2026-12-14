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
    if (!treeData) return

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
    clipboard = { path: contextTargetNode.path, name: contextTargetNode.name, type: contextTargetNode.type, mode: 'cut' }
})

btnCopy.addEventListener('click', () => {
    treeCtx.style.display = 'none'
    if (!contextTargetNode || contextTargetNode === treeData) return
    clipboard = { path: contextTargetNode.path, name: contextTargetNode.name, type: contextTargetNode.type, mode: 'copy' }
})

btnPaste.addEventListener('click', async () => {
    treeCtx.style.display = 'none'
    if (!clipboard || !clipboard.path || !window.dumbAPI) return

    const dest = contextTargetNode && contextTargetNode.type === "folder" ? contextTargetNode : treeData
    if (!dest) return

    const destinationPath = joinPath(dest.path, clipboard.name)
    if (destinationPath === clipboard.path) return

    expandedPaths.add(dest.path)

    if (clipboard.mode === 'cut') {
        if (isPathInside(dest.path, clipboard.path)) return
        const movedNode = findNodeByPath(clipboard.path)
        const moved = await window.dumbAPI.renamePath(clipboard.path, destinationPath)
        if (moved) {
            remapNodePathPrefix(movedNode, clipboard.path, destinationPath)
            remapExpandedPaths(clipboard.path, destinationPath)
            remapTabPaths(clipboard.path, destinationPath)
        }
        clipboard = null
    } else {
        if (isPathInside(dest.path, clipboard.path)) return
        await window.dumbAPI.copyPath(clipboard.path, destinationPath)
    }

    await refreshTree(true)
})

btnExpand.addEventListener('click', async () => {
    treeCtx.style.display = 'none'
    await expandAllFolders(treeData)
    renderScannedTree()
})

btnCollapse.addEventListener('click', () => {
    treeCtx.style.display = 'none'
    if (treeData) expandedPaths.add(treeData.path)
    if (treeData && treeData.children) treeData.children.forEach(c => setExpandAll(c, false))
    renderScannedTree()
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
