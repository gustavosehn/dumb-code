const dumbKeywords = new Set(['require', 'if', 'else', 'pad', 'db', 'dw', 'while', 'for', 'fn', 'put', 'mut', 'const', 'move', 'jump', 'halt', 'xor', 'bits', 'org'])
const dumbTypes = new Set(['void', 'char', 'int', 'float', 'double', 'str'])
const dumbRegisters = new Set([
    'al', 'ah', 'bl', 'bh', 'cl', 'ch', 'dl', 'dh',
    'sil', 'dil', 'spl', 'bpl',
    'ax', 'bx', 'cx', 'dx', 'si', 'di', 'sp', 'bp',
    'eax', 'ebx', 'ecx', 'edx', 'esi', 'edi', 'esp', 'ebp', 'eip',
    'rax', 'rbx', 'rcx', 'rdx', 'rsi', 'rdi', 'rsp', 'rbp', 'rip',
    'cs', 'ds', 'es', 'fs', 'gs', 'ss'
])

for (let registerIndex = 8; registerIndex <= 15; registerIndex++) {
    dumbRegisters.add('r' + registerIndex)
    dumbRegisters.add('r' + registerIndex + 'b')
    dumbRegisters.add('r' + registerIndex + 'w')
    dumbRegisters.add('r' + registerIndex + 'd')
}

function tokenizeDumbLine(line, state) {
    const tokens = []
    let index = 0

    while (index < line.length) {
        const char = line[index]
        const rest = line.substring(index)

        if (state.inBlockComment) {
            const endIndex = line.indexOf('*/', index)
            if (endIndex === -1) {
                tokens.push({ start: index, end: line.length, type: 'comment' })
                return tokens
            }
            tokens.push({ start: index, end: endIndex + 2, type: 'comment' })
            state.inBlockComment = false
            index = endIndex + 2
            continue
        }

        if (rest.startsWith('//')) {
            tokens.push({ start: index, end: line.length, type: 'comment' })
            return tokens
        }

        if (rest.startsWith('/*')) {
            const endIndex = line.indexOf('*/', index + 2)
            if (endIndex === -1) {
                tokens.push({ start: index, end: line.length, type: 'comment' })
                state.inBlockComment = true
                return tokens
            }
            tokens.push({ start: index, end: endIndex + 2, type: 'comment' })
            index = endIndex + 2
            continue
        }

        if (char === '"' || char === "'") {
            const end = DumbSyntax.scanQuoted(line, index, char)
            tokens.push({ start: index, end, type: 'string' })
            index = end
            continue
        }

        if (char === ':') {
            const moduleMatch = rest.match(/^:[A-Za-z_]\w*:/)
            if (moduleMatch) {
                tokens.push({ start: index, end: index + moduleMatch[0].length, type: 'module' })
                index += moduleMatch[0].length
                continue
            }
        }

        if (rest.startsWith('>>')) {
            tokens.push({ start: index, end: index + 2, type: 'keyword' })
            index += 2
            continue
        }

        const numberMatch = rest.match(/^(?:0[xX][0-9a-fA-F]+|\d[0-9A-Fa-f]*[hH]\b|\d+(?:\.\d+)?)/)
        if (numberMatch) {
            tokens.push({ start: index, end: index + numberMatch[0].length, type: 'number' })
            index += numberMatch[0].length
            continue
        }

        const wordMatch = rest.match(/^[A-Za-z_]\w*/)
        if (wordMatch) {
            const word = wordMatch[0]
            const wordEnd = index + word.length
            if (dumbRegisters.has(word.toLowerCase())) tokens.push({ start: index, end: wordEnd, type: 'register' })
            else if (dumbKeywords.has(word)) tokens.push({ start: index, end: wordEnd, type: 'keyword' })
            else if (dumbTypes.has(word)) tokens.push({ start: index, end: wordEnd, type: 'type' })
            else if (/^[0-9A-Fa-f]+[hH]$/.test(word)) tokens.push({ start: index, end: wordEnd, type: 'number' })
            else if (line[wordEnd] === '(') tokens.push({ start: index, end: wordEnd, type: 'function' })
            else tokens.push({ start: index, end: wordEnd, type: 'variable' })
            index = wordEnd
            continue
        }

        index += 1
    }

    return tokens
}

function findDumbFunctionAtCaret(doc, pos) {
    const stack = []
    let pendingFnHeader = null
    const caretLine = doc.lineAt(pos)

    for (let lineNumber = 1; lineNumber <= caretLine.number; lineNumber++) {
        const line = doc.line(lineNumber)
        const limit = lineNumber === caretLine.number ? pos - line.from : line.text.length
        const text = line.text.slice(0, limit)

        const fnMatch = text.match(/^\s*fn\b[^{]*/)
        if (fnMatch) pendingFnHeader = fnMatch[0].trim()

        for (const char of text) {
            if (char === ';') {
                pendingFnHeader = null
            } else if (char === '{') {
                stack.push(pendingFnHeader ? { kind: 'fn', header: pendingFnHeader } : { kind: 'block' })
                pendingFnHeader = null
            } else if (char === '}') {
                stack.pop()
            }
        }
    }

    for (let index = stack.length - 1; index >= 0; index--) {
        if (stack[index].kind === 'fn') return stack[index].header
    }

    return null
}

const dumbStdBuiltins = new Set(['print', 'println', 'printc', 'readLine', 'strip', 'split'])

function collectDumbDeclaredNames(maskedLines) {
    const declared = new Set()

    for (const text of maskedLines) {
        const labelMatch = text.match(/^\s*([A-Za-z_]\w*)\s*:/)
        if (labelMatch) declared.add(labelMatch[1])

        for (const match of text.matchAll(/\bfn\s+(\w+)\s*\(/g)) {
            declared.add(match[1])
        }

        for (const match of text.matchAll(/\bfn\s+(?:void|char|int|float|double|str)\s*\*?\s*(\w+)\s*\(/g)) {
            declared.add(match[1])
        }

        for (const match of text.matchAll(/\bfn\s+[A-Za-z_]\w*\s*\(([^)]*)\)/g)) {
            for (const param of match[1].split(',')) {
                const words = param.match(/[A-Za-z_]\w*/g) || []
                const name = words.filter(word => !dumbTypes.has(word) && !dumbKeywords.has(word)).pop()
                if (name) declared.add(name)
            }
        }

        for (const match of text.matchAll(/\b(?:void|char|int|float|double|str)\s*\*?\s*(?:(?:mut|const)\s+)?(\w+)/g)) {
            declared.add(match[1])
        }
    }

    return declared
}

function findMissingSemicolonsCStyle(lines, isDumb) {
    const errors = []

    for (let index = 0; index < lines.length; index++) {
        const lineInfo = lines[index]
        const masked = lineInfo.masked
        const trimmed = masked.trim()
        if (!trimmed) continue
        if (lineInfo.tokens.length > 0 && lineInfo.tokens[0].type === 'preprocessor') continue
        if (trimmed.endsWith(';') || trimmed.endsWith('{') || trimmed.endsWith('}')) continue
        if (/^(if|else|for|while)\b/.test(trimmed)) continue
        if (isDumb && /^fn\b/.test(trimmed)) continue
        const lastChar = trimmed.charAt(trimmed.length - 1)
        if (lastChar === ',' || lastChar === '(' || lastChar === '[') continue
        if (/[+\-*\/%=<>!&|?:.\\]$/.test(trimmed)) continue

        let next = null
        for (let nextIndex = index + 1; nextIndex < lines.length; nextIndex++) {
            if (lines[nextIndex].masked.trim()) {
                next = lines[nextIndex]
                break
            }
        }

        if (next) {
            const nextTrimmed = next.masked.trim()
            if (nextTrimmed.startsWith('{') || nextTrimmed.startsWith(')') ||
                nextTrimmed.startsWith(']') || nextTrimmed.startsWith('}')) continue
            if (/^[.\-+*\/%<>=&|?:]/.test(nextTrimmed)) continue
        }

        const endOffset = masked.trimEnd().length
        errors.push({
            from: lineInfo.from + endOffset - 1,
            to: lineInfo.from + endOffset,
            message: "Missing ';'"
        })
    }

    return errors
}

function dumbReturnKind(value, varTypes) {
    let text = String(value).trim()
    if (text.startsWith('-') || text.startsWith('+')) text = text.slice(1).trim()
    if (text.startsWith('"')) return 'str'
    if (text.startsWith("'")) return 'char'
    if (/^0[xX][0-9a-fA-F]+$/.test(text)) return 'int'
    if (/^\d[0-9A-Fa-f]*[hH]$/.test(text)) return 'int'
    if (/^(?:\d+\.\d*|\.\d+)(?:[eE][+-]?\d+)?$/.test(text)) return 'float'
    if (/^\d+$/.test(text)) return 'int'
    if (/^[A-Za-z_]\w*$/.test(text)) return varTypes.get(text) || null
    return null
}

function findDumbErrors(doc, helpers) {
    const lines = helpers.lines()
    const errors = DumbSyntax.checkBrackets(lines)

    const maskedLines = lines.map(line => line.masked)
    for (const text of helpers.includedTexts()) {
        for (const line of helpers.linesForText(text)) maskedLines.push(line.masked)
    }

    const declared = collectDumbDeclaredNames(maskedLines)
    const hasStd = helpers.includes().includes('std')
    const known = new Set([...dumbKeywords, ...dumbTypes, ...dumbRegisters, ...(hasStd ? dumbStdBuiltins : []), ...declared])
    const reportedStd = new Set()

    for (const lineInfo of lines) {
        for (const token of lineInfo.tokens) {
            if (token.type !== 'variable' && token.type !== 'function') continue

            const word = lineInfo.text.slice(token.start, token.end)
            const from = lineInfo.from + token.start
            const to = lineInfo.from + token.end

            if (dumbStdBuiltins.has(word) && !declared.has(word)) {
                if (!hasStd && !reportedStd.has(word)) {
                    reportedStd.add(word)
                    errors.push({
                        from, to,
                        message: (token.type === 'function'
                            ? "Call to undeclared function '" + word + "'"
                            : "'" + word + "' is not declared") + " (add 'require :std:')"
                    })
                }
                continue
            }

            if (known.has(word)) continue

            const suggestion = DumbSyntax.closestMatch(word, [...known])
            errors.push({
                from,
                to,
                message: (token.type === 'function'
                    ? "Call to undeclared function '" + word + "'"
                    : "Unknown identifier '" + word + "'") +
                    (suggestion ? ". Did you mean '" + suggestion + "'?" : '')
            })
        }
    }

    for (const lineInfo of lines) {
        const match = lineInfo.masked.match(/^\s*fn\s+(\w+)\s*\(/)
        if (!match || dumbTypes.has(match[1])) continue

        const nameStart = lineInfo.masked.indexOf(match[1], lineInfo.masked.indexOf(match[0]))
        errors.push({
            from: lineInfo.from + nameStart,
            to: lineInfo.from + nameStart + match[1].length,
            message: "Missing return type for function '" + match[1] + "'"
        })
    }

    const varTypes = new Map()
    for (const text of maskedLines) {
        for (const match of text.matchAll(/\b(void|char|int|float|double|str)\s*\*?\s*(?:(?:mut|const)\s+)?(\w+)/g)) {
            varTypes.set(match[2], match[1])
        }

        for (const match of text.matchAll(/\bfn\s+[A-Za-z_]\w*\s*\(([^)]*)\)/g)) {
            for (const param of match[1].split(',')) {
                const words = param.match(/[A-Za-z_]\w*/g) || []
                const typeWord = words.find(word => dumbTypes.has(word))
                const name = words.filter(word => !dumbTypes.has(word) && !dumbKeywords.has(word)).pop()
                if (typeWord && name) varTypes.set(name, typeWord)
            }
        }
    }

    const fnStack = []
    let pendingFn = null

    for (const lineInfo of lines) {
        const fnTypedMatch = lineInfo.masked.match(/^\s*fn\s+(\w+)\s*\*?\s*(\w+)\s*\(/)
        const fnUntypedMatch = lineInfo.masked.match(/^\s*fn\s+(\w+)\s*\(/)
        if (fnTypedMatch) {
            pendingFn = { returnType: fnTypedMatch[1], name: fnTypedMatch[2] }
        } else if (fnUntypedMatch) {
            pendingFn = { returnType: null, name: fnUntypedMatch[1] }
        }

        let enclosingFn = pendingFn
        if (!enclosingFn) {
            for (let index = fnStack.length - 1; index >= 0; index--) {
                if (fnStack[index].kind === 'fn') {
                    enclosingFn = fnStack[index]
                    break
                }
            }
        }

        if (enclosingFn && enclosingFn.returnType) {
            for (const returnMatch of lineInfo.masked.matchAll(/>>/g)) {
                const exprStart = returnMatch.index + 2
                let exprEnd = lineInfo.masked.indexOf(';', exprStart)
                if (exprEnd === -1) exprEnd = lineInfo.masked.length
                const braceEnd = lineInfo.masked.indexOf('}', exprStart)
                if (braceEnd !== -1 && braceEnd < exprEnd) exprEnd = braceEnd

                const exprText = lineInfo.text.slice(exprStart, exprEnd).trim()
                if (!exprText) continue

                const rangeEnd = lineInfo.from + returnMatch.index +
                    lineInfo.masked.slice(returnMatch.index, exprEnd).trimEnd().length

                const actualKind = dumbReturnKind(exprText, varTypes)

                if (enclosingFn.returnType === 'void') {
                    errors.push({
                        from: lineInfo.from + returnMatch.index,
                        to: rangeEnd,
                        message: "Function '" + enclosingFn.name + "' is declared void, but it returns " +
                            (actualKind ? DumbSyntax.displayType(actualKind) : 'a value')
                    })
                    continue
                }

                if (!actualKind) continue

                const compatible = actualKind === enclosingFn.returnType ||
                    (actualKind === 'int' && (enclosingFn.returnType === 'float' || enclosingFn.returnType === 'double')) ||
                    (actualKind === 'float' && enclosingFn.returnType === 'double')
                if (compatible) continue

                errors.push({
                    from: lineInfo.from + returnMatch.index,
                    to: rangeEnd,
                    message: "Function '" + enclosingFn.name + "' returns " + DumbSyntax.displayType(enclosingFn.returnType) +
                        ", but '>>' returns " + DumbSyntax.displayType(actualKind)
                })
            }
        }

        for (const char of lineInfo.masked) {
            if (char === ';') {
                pendingFn = null
            } else if (char === '{') {
                fnStack.push(pendingFn
                    ? { kind: 'fn', returnType: pendingFn.returnType, name: pendingFn.name }
                    : { kind: 'block' })
                pendingFn = null
            } else if (char === '}') {
                fnStack.pop()
                pendingFn = null
            }
        }
    }

    const signatures = new Map()
    for (const text of maskedLines) {
        for (const [name, signature] of DumbSyntax.parseCallSignatures(text, 'dumb')) {
            signatures.set(name, signature)
        }
    }
    errors.push(...DumbSyntax.checkCalls(lines.map(line => line.masked).join('\n'), signatures, lines.map(line => line.text).join('\n'), { languageId: 'dumb', varTypes }))

    errors.push(...findMissingSemicolonsCStyle(lines, true))
    return errors
}

DumbSyntax.registerLanguage({
    id: 'dumb',
    extensions: ['dumb'],
    icon: { image: 'img/dumb.png' },
    createState: () => ({ inBlockComment: false }),
    tokenize: tokenizeDumbLine,
    breadcrumb: findDumbFunctionAtCaret,
    diagnostics: findDumbErrors,
    completions: (doc, pos, prefix, helpers) => {
        const maskedLines = helpers.lines().map(line => line.masked)
        for (const text of helpers.includedTexts()) {
            for (const line of helpers.linesForText(text)) maskedLines.push(line.masked)
        }

        const declared = collectDumbDeclaredNames(maskedLines)
        const items = [...declared]
        if (helpers.includes().includes('std')) items.push(...dumbStdBuiltins)
        items.push(...dumbKeywords, ...dumbTypes, ...dumbRegisters)

        return [...new Set(items)]
    },
    indent: {
        unit: '\t',
        increaseAfter: (line) => line.trimEnd().endsWith('{'),
        closers: '}'
    }
})
