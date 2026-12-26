import type { MiddlewareFn } from "grammy"
import { Api } from "grammy"
import type {
    GrullyI18nApiFlavor,
    GrullyI18nContext,
    GrullyI18nFlavor,
    GrullyI18nInitOptions,
    GrullyI18nLocalesDict,
    GrullyI18nLocalesInfo,
    GrullyI18nOptions,
    GrullyI18nSessionData,
    GrullyI18nVars,
    GrullyMiddleware
} from "./types"
import { readdirSync } from "node:fs"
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

    const endFilename = '.' + extension
    const locales: GrullyI18nLocalesDict = {}
    const compileOptions: GrullyI18nInitOptions = {
        isDebug,
        needCache,
        rootFolder: folder
    }
    init(compileOptions)

    const availableLanguages: string[] = readdirSync(
        folder,
        {
            withFileTypes: true
        }
    )
        .filter(v => v.isDirectory())
        .map(v => v.name)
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

        const skipPath = join(folder, lang)
        const skipPathLength = skipPath.length

        const fullPaths = readdirSync(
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

        for (const fullPath of fullPaths) {
            const key = skipExtension(
                skipPathLength,
                fullPath
            )

            if (!locales[key]) locales[key] = {}

            if (needCache) {
                try {
                    locales[key][lang] = compile({
                        ...compileOptions,
                        path: fullPath,
                        key
                    })
                }
                catch (error) {
                    locales[key][lang] = () => {
                        throw error
                    }
                }
            }
            else {
                locales[key][lang] = vars => render({
                    ...compileOptions,
                    vars,
                    path: fullPath,
                    key
                })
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
        const renderFromDisk = (targetLang: string) => render({
            ...compileOptions,
            vars,
            path: join(folder, targetLang, key.replaceAll(separator, path.sep)) + endFilename,
            key
        })
        const renderCached = (targetLang: string) => {
            const compileFunction = locales[key]?.[targetLang]
            return compileFunction ? compileFunction(vars) : undefined
        }
        const tryRender = (targetLang: string): string | undefined => {
            return needCache
                ? renderCached(targetLang)
                : renderFromDisk(targetLang)
        }

        try {
            try {
                const result = tryRender(lang)
                if (result !== undefined) return result
            }
            catch (e) {
                if (lang === defaultLocale) throw e

                const fallback = tryRender(defaultLocale)
                if (fallback !== undefined) return fallback
                throw e
            }

            if (lang !== defaultLocale) {
                const fallback = tryRender(defaultLocale)
                if (fallback !== undefined) return fallback
            }

            return dummyText
        }
        catch (e) {
            if (onError) {
                onError(e, { key, lang })
            }
            else if (isDebug) {
                console.error('[grully] ctx.t', e)
            }
            return dummyText
        }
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
