const cppBaseKeywords = [
    'auto', 'break', 'case', 'const', 'continue', 'default', 'do', 'else', 'enum', 'extern', 'for',
    'goto', 'if', 'inline', 'register', 'restrict', 'return', 'sizeof', 'static', 'struct', 'switch',
    'typedef', 'union', 'volatile', 'while'
]
const cppKeywords = [
    ...cppBaseKeywords,
    'alignas', 'alignof', 'and', 'and_eq', 'asm', 'bitand', 'bitor', 'catch', 'char8_t', 'char16_t',
    'char32_t', 'class', 'compl', 'concept', 'consteval', 'constexpr', 'constinit', 'const_cast',
    'co_await', 'co_return', 'co_yield', 'decltype', 'delete', 'dynamic_cast', 'explicit', 'export',
    'final', 'friend', 'mutable', 'namespace', 'new', 'noexcept', 'not', 'not_eq', 'nullptr', 'operator',
    'or', 'or_eq', 'override', 'private', 'protected', 'public', 'reinterpret_cast', 'requires',
    'static_assert', 'static_cast', 'template', 'this', 'thread_local', 'throw', 'try', 'typeid',
    'typename', 'using', 'virtual', 'wchar_t', 'xor', 'xor_eq'
]
const cppTypes = ['void', 'char', 'short', 'int', 'long', 'float', 'double', 'signed', 'unsigned', '_Bool', 'bool', 'wchar_t', 'char8_t', 'char16_t', 'char32_t']
const cppConstants = ['NULL', 'nullptr', 'true', 'false']
const cppFunctions = [
    'printf', 'fprintf', 'sprintf', 'snprintf', 'puts', 'putchar', 'scanf', 'sscanf',
    'std::cout', 'std::cin', 'std::cerr', 'std::endl', 'std::string', 'std::vector',
    'cout', 'cin', 'cerr', 'endl', 'getline', 'to_string', 'stoi', 'malloc', 'free'
]

const tokenizeCppLine = DumbSyntax.createCStyleTokenizer({
    keywords: cppKeywords,
    types: cppTypes,
    constants: cppConstants
})

function createCppState() {
    return { inBlockComment: false }
}

const cppDiagnosticConfig = { keywords: cppKeywords, types: cppTypes, constants: cppConstants, functions: cppFunctions, headerFunctions: { ...cHeaderFunctions, iostream: ['cout', 'cin', 'cerr', 'endl'], string: ['string', 'getline'], vector: ['vector'] }, isCpp: true }

DumbSyntax.registerLanguage({
    id: 'cpp',
    extensions: ['cpp', 'cc', 'cxx', 'c++', 'hpp', 'hh', 'hxx', 'h++', 'ipp'],
    icon: { glyph: '\uE61D' },
    createState: createCppState,
    tokenize: tokenizeCppLine,
    breadcrumb: (doc, pos) => DumbSyntax.findBraceFunctionAtCaret(doc, pos, { createState: createCppState, tokenize: tokenizeCppLine }, {
        controlKeywords: ['if', 'else', 'for', 'while', 'switch', 'catch', 'do', 'try', 'finally']
    }),
    diagnostics: (doc, helpers) => findCLikeErrors(doc, helpers, cppDiagnosticConfig),
    completions: (doc, pos, prefix, helpers) => collectCLikeCompletions(helpers, cppDiagnosticConfig),
    indent: {
        unit: '\t',
        increaseAfter: (line) => line.trimEnd().endsWith('{'),
        closers: '}'
    }
})
