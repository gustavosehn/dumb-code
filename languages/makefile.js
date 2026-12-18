function tokenizeMakefileLine(line, state) {
    const tokens = []
    let index = line.search(/\S/)
    if (index === -1) return tokens

    const firstChar = line[index]

    if (firstChar === '#') {
        tokens.push({ start: index, end: line.length, type: 'comment' })
        return tokens
    }

    if (state.inRecipe) {
        let recipeEnd = line.length
        let commentIndex = -1

        for (let charIndex = index; charIndex < line.length; charIndex++) {
            if (line[charIndex] === '#' && (charIndex === index || line[charIndex - 1] === ' ' || line[charIndex - 1] === '\t')) {
                commentIndex = charIndex
                recipeEnd = commentIndex
                break
            }
        }

        const commandMatch = line.slice(index, recipeEnd).match(/^(\S+)\s*/)
        if (commandMatch) {
            const commandEnd = index + commandMatch[1].length
            tokens.push({ start: index, end: commandEnd, type: 'command' })

            let argumentIndex = commandEnd
            while (argumentIndex < recipeEnd) {
                const argumentMatch = line.slice(argumentIndex, recipeEnd).match(/^\s*(\S+)/)
                if (!argumentMatch) break

                const tokenStart = argumentIndex + argumentMatch[0].indexOf(argumentMatch[1])
                const tokenEnd = tokenStart + argumentMatch[1].length
                tokens.push({ start: tokenStart, end: tokenEnd, type: 'argument' })
                argumentIndex = tokenEnd
            }
        }

        if (commentIndex !== -1) {
            tokens.push({ start: commentIndex, end: line.length, type: 'comment' })
        }

        if (!line.trimEnd().endsWith('\\')) state.inRecipe = false
        return tokens
    }

    const targetColonIndex = line.indexOf(':', index)
    const isSimpleAssignment = /^\s*[A-Za-z_][\w.]*\s*:=/.test(line)
    if (targetColonIndex !== -1 && !isSimpleAssignment) {
        const targetText = line.slice(index, targetColonIndex)
        if (targetText.trim() && !targetText.includes('=') && !targetText.includes('#')) {
        const targetEnd = index + targetText.trimEnd().length
            tokens.push({ start: index, end: targetEnd, type: 'target' })

            const restIndex = targetColonIndex + 1
            const commentIndex = line.indexOf('#', restIndex)
            const dependencyEnd = commentIndex === -1 ? line.length : commentIndex

            let dependencyIndex = restIndex
            while (dependencyIndex < dependencyEnd) {
                const dependencyMatch = line.slice(dependencyIndex, dependencyEnd).match(/^\s*(\S+)/)
                if (!dependencyMatch) break

                const tokenStart = dependencyIndex + dependencyMatch[0].indexOf(dependencyMatch[1])
                const tokenEnd = tokenStart + dependencyMatch[1].length
                tokens.push({ start: tokenStart, end: tokenEnd, type: 'variable' })
                dependencyIndex = tokenEnd
            }

            if (commentIndex !== -1) {
                tokens.push({ start: commentIndex, end: line.length, type: 'comment' })
            }

            state.inRecipe = true
            return tokens
        }
    }

    const variableMatch = line.slice(index).match(/^([A-Za-z_][\w.]*)\s*(:\+|\?=|:=|\+=|=)/)
    if (variableMatch) {
        const identifierEnd = index + variableMatch[1].length
        const operatorStart = identifierEnd + variableMatch[0].slice(variableMatch[1].length).indexOf(variableMatch[2])
        const equalsIndex = operatorStart + variableMatch[2].length - 1
        tokens.push({ start: index, end: identifierEnd, type: 'variable' })
        tokens.push({
            start: identifierEnd,
            end: Math.min(line.length, equalsIndex + 1),
            type: 'variable'
        })

        let valueIndex = equalsIndex + 1
        let commentIndex = -1
        for (let charIndex = valueIndex; charIndex < line.length; charIndex++) {
            if (line[charIndex] === '#' && (charIndex === valueIndex || line[charIndex - 1] === ' ' || line[charIndex - 1] === '\t')) {
                commentIndex = charIndex
                break
            }
        }
        const valueEnd = commentIndex === -1 ? line.length : commentIndex

        while (valueIndex < valueEnd) {
            const valueMatch = line.slice(valueIndex, valueEnd).match(/^\s*(\S+)/)
            if (!valueMatch) break

            const tokenStart = valueIndex + valueMatch[0].indexOf(valueMatch[1])
            const tokenEnd = tokenStart + valueMatch[1].length
            tokens.push({ start: tokenStart, end: tokenEnd, type: 'constant' })
            valueIndex = tokenEnd
        }

        if (commentIndex !== -1) tokens.push({ start: commentIndex, end: line.length, type: 'comment' })
    }

    return tokens
}

function findMakefileTargetBreadcrumbs(doc, pos) {
    const caretLine = doc.lineAt(pos)
    const state = { inRecipe: false }

    for (let lineNumber = 1; lineNumber < caretLine.number; lineNumber++) {
        tokenizeMakefileLine(doc.line(lineNumber).text, state)
    }

    if (!state.inRecipe) return null

    for (let lineNumber = caretLine.number - 1; lineNumber >= 1; lineNumber--) {
        const line = doc.line(lineNumber)
        const targetMatch = line.text.match(/^([^\s:=#][^:=#]*?):(?:\s|$|#)/)
        if (targetMatch) return targetMatch[1].trim()
    }

    return null
}

DumbSyntax.registerLanguage({
    id: 'makefile',
    filename: 'Makefile',
    extensions: ['mk', 'mak', 'make'],
    icon: { glyph: '\uE615', color: '#808080' },
    createState: () => ({ inRecipe: false }),
    tokenize: tokenizeMakefileLine,
    breadcrumb: findMakefileTargetBreadcrumbs,
    indent: {
        unit: '\t',
        increaseAfter: (line) => line.trimEnd().endsWith(':'),
        closers: ''
    }
})
