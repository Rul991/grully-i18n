import type { MiddlewareFn } from "grammy"
import { Api } from "grammy"
import type {
    GrullyI18nApiFlavor,
    GrullyI18nContext,
    GrullyI18nErrorInfo,
    GrullyI18nFlavor,
    GrullyI18nInitOptions,
    GrullyI18nLocalesDict,
    GrullyI18nLocalesInfo,
    GrullyI18nOptions,
    GrullyI18nSessionData,
    GrullyI18nVars,
    GrullyMiddleware
} from "./types"
import { existsSync, readdirSync } from "node:fs"
import path, { join } from "node:path"

type GrullyI18nInternal = {
    info: GrullyI18nLocalesInfo
    translate: (lang: string, key: string, vars?: GrullyI18nVars) => string
}

const API_INSTANCE = Symbol.for('@grully/i18n/api-instance')
const API_PATCHED = Symbol.for('@grully/i18n/api-patched')

let fallbackInstance: GrullyI18nInternal | undefined

const resolveApiInstance = (api: unknown): GrullyI18nInternal | undefined => {
    if (api && typeof api === 'object') {
        const instance = (api as Record<PropertyKey, unknown>)[API_INSTANCE]
        if (instance) return instance as GrullyI18nInternal
    }
    return fallbackInstance
}

const patchApiPrototype = (prototype: object | null) => {
    if (!prototype || Object.prototype.hasOwnProperty.call(prototype, API_PATCHED)) return

    Object.defineProperty(prototype, API_PATCHED, {
        value: true
    })

    Object.defineProperty(prototype, 't', {
        configurable: true,
        writable: true,
        value: function (
            this: unknown,
            key: string,
            vars?: GrullyI18nVars,
            lang?: string
        ) {
            const instance = resolveApiInstance(this)
            if (!instance) {
                throw new Error('[grully] i18n is not initialized')
            }

            return instance.translate(
                lang ?? instance.info.defaultLocale,
                key,
                vars
            )
        }
    })

    Object.defineProperty(prototype, 'i18n', {
        configurable: true,
        enumerable: false,
        get(this: unknown) {
            const instance = resolveApiInstance(this)
            if (!instance) {
                throw new Error('[grully] i18n is not initialized')
            }
            return instance.info
        }
    })
}

const bindApiToInstance = (api: object, instance: GrullyI18nInternal) => {
    patchApiPrototype(Object.getPrototypeOf(api))
    Object.defineProperty(api, API_INSTANCE, {
        configurable: true,
        value: instance
    })
}

/** Factory function that creates the i18n middleware */
export const i18n = <C extends GrullyI18nContext>(
    options: GrullyI18nOptions
): GrullyMiddleware<C> => {
    const {
        defaultLocale,
        folder,
        plugin,
        needCache = true,
        isDebug = false,
        separator = '/',
        onError
    } = options

    const {
        init = () => { },
        render,
        compile,
        extension
    } = plugin

    const reportError = (error: unknown, info: GrullyI18nErrorInfo) => {
        if (onError) {
            try {
                onError(error, info)
            }
            catch (onErrorError) {
                if (isDebug) {
                    console.error('[grully] onError hook threw', onErrorError)
                }
            }
        }
        else if (isDebug) {
            console.error('[grully] ctx.t', error)
        }
    }

    const createMissingError = (key: string, lang: string) => {
        return Object.assign(
            new Error(`Translation not found for key "${key}" (${lang})`),
            { code: 'translation-not-found' }
        )
    }

    const endFilename = '.' + extension
    const locales: GrullyI18nLocalesDict = {}
    const rawLocales: GrullyI18nLocalesDict = {}
    const failedCompileKeys = new Set<string>()
    const compileOptions: GrullyI18nInitOptions = {
        isDebug,
        needCache,
        rootFolder: folder
    }

    try {
        init(compileOptions)
    }
    catch (error) {
        reportError(error, {
            key: '',
            lang: '',
            phase: 'init',
            file: folder
        })
    }

    let availableLanguages: string[] = []
    try {
        availableLanguages = readdirSync(
            folder,
            {
                withFileTypes: true
            }
        )
            .filter(v => v.isDirectory())
            .map(v => v.name)
    }
    catch (error) {
        reportError(error, {
            key: '',
            lang: '',
            phase: 'scan',
            file: folder
        })
    }
    const knownLocales = new Set(availableLanguages)

    const skipExtension = (skipPathLength: number, fullPath: string) => {
        const startIdx = skipPathLength + 1
        const trimmed = fullPath.slice(startIdx)
        const lastDot = trimmed.lastIndexOf('.')
        const key = lastDot !== -1 ? trimmed.slice(0, lastDot) : trimmed

        return key.replaceAll(path.sep, separator)
    }

    for (const lang of availableLanguages) {
        const langFolderPath = join(folder, lang)
        const skipPathLength = langFolderPath.length

        let fullPaths: string[] = []
        try {
            fullPaths = readdirSync(
                langFolderPath,
                {
                    withFileTypes: true,
                    recursive: true
                }
            )
                .filter(v => v.isFile() && v.name.endsWith(endFilename))
                .map(v => {
                    return join(v.parentPath, v.name)
                })
        }
        catch (error) {
            reportError(error, {
                key: '',
                lang,
                phase: 'scan',
                file: langFolderPath
            })
            continue
        }

        for (const fullPath of fullPaths) {
            const key = skipExtension(
                skipPathLength,
                fullPath
            )

            if (needCache) {
                try {
                    const compileFunction = compile({
                        ...compileOptions,
                        path: fullPath,
                        key
                    })
                    if (!rawLocales[key]) rawLocales[key] = {}
                    rawLocales[key][lang] = compileFunction
                    if (!locales[key]) locales[key] = {}
                    locales[key][lang] = vars => {
                        try {
                            return compileFunction(vars ?? {})
                        }
                        catch (error) {
                            reportError(error, {
                                key,
                                lang,
                                phase: 'render',
                                file: fullPath
                            })
                            return `{{ ${key} }}`
                        }
                    }
                }
                catch (error) {
                    failedCompileKeys.add(`${lang}\0${key}`)
                    reportError(error, {
                        key,
                        lang,
                        phase: 'compile',
                        file: fullPath
                    })
                }
            }
            else {
                if (!locales[key]) locales[key] = {}
                locales[key][lang] = vars => {
                    try {
                        if (!existsSync(fullPath)) {
                            reportError(createMissingError(key, lang), {
                                key,
                                lang,
                                phase: 'missing',
                                file: fullPath
                            })
                            return `{{ ${key} }}`
                        }

                        return render({
                            ...compileOptions,
                            vars: vars ?? {},
                            path: fullPath,
                            key
                        })
                    }
                    catch (error) {
                        reportError(error, {
                            key,
                            lang,
                            phase: 'render',
                            file: fullPath
                        })
                        return `{{ ${key} }}`
                    }
                }
            }
        }
    }

    type GetTextOptions = {
        lang: string
        vars: GrullyI18nVars
        key: string
    }

    const getText = ({
        lang,
        vars,
        key
    }: GetTextOptions) => {
        const dummyText = `{{ ${key} }}`
        const getFilePath = (targetLang: string) => {
            return join(folder, targetLang, key.replaceAll(separator, path.sep)) + endFilename
        }
        const renderFromDisk = (targetLang: string): string | undefined => {
            const filePath = getFilePath(targetLang)
            if (!existsSync(filePath)) return undefined

            return render({
                ...compileOptions,
                vars,
                path: filePath,
                key
            })
        }
        const renderCached = (targetLang: string): string | null | undefined => {
            const compileFunction = rawLocales[key]?.[targetLang]
            if (compileFunction) return compileFunction(vars)
            if (failedCompileKeys.has(`${targetLang}\0${key}`)) return null
            return undefined
        }
        const attemptRender = (targetLang: string): string | null | undefined => {
            try {
                return needCache
                    ? renderCached(targetLang)
                    : renderFromDisk(targetLang)
            }
            catch (error) {
                reportError(error, {
                    key,
                    lang: targetLang,
                    phase: 'render',
                    file: getFilePath(targetLang)
                })
                return null
            }
        }

        const primary = attemptRender(lang)
        if (typeof primary === 'string') return primary

        let fallback: string | null | undefined
        if (lang !== defaultLocale) {
            fallback = attemptRender(defaultLocale)
            if (typeof fallback === 'string') return fallback
        }

        if (primary === undefined && (lang === defaultLocale || fallback === undefined)) {
            reportError(createMissingError(key, lang), {
                key,
                lang,
                phase: 'missing',
                file: getFilePath(lang)
            })
        }

        return dummyText
    }

    const staticInfo: GrullyI18nLocalesInfo = {
        locales,
        availableLanguages,
        defaultLocale
    }

    const internal: GrullyI18nInternal = {
        info: staticInfo,
        translate: (lang, key, vars) => getText({
            key,
            vars: vars ?? {},
            lang
        })
    }
    fallbackInstance = internal
    patchApiPrototype(Api.prototype)

    const middlewareFn: MiddlewareFn<C> = async (ctx, next) => {
        bindApiToInstance(ctx.api, internal)

        const session = (ctx as { session?: GrullyI18nSessionData }).session
        let languageCode = [session?.languageCode, ctx.from?.language_code]
            .find(lang => {
                return !!lang && knownLocales.has(lang)
            }) ?? defaultLocale

        ctx.t = (key, vars = {}) => {
            return getText({
                key,
                vars,
                lang: languageCode
            })
        }

        const ctxI18n: GrullyI18nFlavor['i18n'] = {
            ...staticInfo,
            languageCode,
            setLanguage: lang => {
                const nextLanguage = knownLocales.has(lang) ? lang : defaultLocale
                const currentSession = (ctx as { session?: GrullyI18nSessionData }).session

                if (currentSession) {
                    currentSession.languageCode = nextLanguage
                }

                languageCode = nextLanguage
                ctx.i18n.languageCode = nextLanguage

                return nextLanguage
            }
        }

        ctx.i18n = {
            ...ctx.i18n,
            ...ctxI18n
        }

        await next()
    }

    const middlewareObj: GrullyMiddleware<C> = {
        middleware: () => middlewareFn,
        i18n: staticInfo,
        bindApi: api => {
            bindApiToInstance(api, internal)
            return api as GrullyI18nApiFlavor<typeof api>
        }
    }

    return middlewareObj
}
