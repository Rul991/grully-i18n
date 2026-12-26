import type { Api, Context, MiddlewareObj } from "grammy"

/** Variables passed to a translation function */
export type GrullyI18nVars = Record<string, any>
/** Dictionary: translation key > language > compiled function */
export type GrullyI18nLocalesDict = Record<string, Record<string, GrullyI18nCompileFunction>>

export type GrullyI18nCompileOptions = {
    /**
     * Absolute path to the translation file
     */
    path: string
    /**
     * Translation file's key
     */
    key: string
    /**
     * Absolute path to root folder
     */
    rootFolder: string
    isDebug: boolean
    needCache: boolean
}
export type GrullyI18nRenderOptions = GrullyI18nCompileOptions & {
    /**
     * Variables to interpolate
     */
    vars?: GrullyI18nVars
}
export type GrullyI18nInitOptions = Omit<GrullyI18nCompileOptions, 'path' | 'key'>

export type GrullyI18nTranslateFunction = (key: string, vars?: GrullyI18nVars) => string
export type GrullyI18nApiTranslateFunction = (key: string, vars?: GrullyI18nVars, lang?: string) => string
export type GrullyI18nSetLanguageFunction = (lang: string) => string
export type GrullyI18nCompileFunction = (vars?: GrullyI18nVars) => string

/** Static i18n information shared by middleware, context and API instances */
export type GrullyI18nLocalesInfo = {
    /** Dictionary of all loaded locales */
    locales: GrullyI18nLocalesDict
    /**
     * Available languages (e.g. `["en", "ru", "es"]`)
     */
    availableLanguages: string[]
    /**
     * Fallback language code
     */
    defaultLocale: string
}

/**
 * API flavor that adds i18n helpers to a grammY `Api` type.
 * Use it as the second generic argument of `Bot`:
 * ```ts
 * type MyApi = GrullyI18nApiFlavor<Api>
 * const bot = new Bot<MyContext, MyApi>(token)
 * ```
 */
export type GrullyI18nApiFlavor<A extends Api = Api> = A & {
    /**
     * Translates a template key.
     * Uses `lang` (or the default locale when omitted) and falls back to the default locale.
     */
    t: GrullyI18nApiTranslateFunction
    /** Static i18n information (locales, available languages and default locale) */
    readonly i18n: GrullyI18nLocalesInfo
}

export type GrullyI18nFlavor<C extends Context = Context> = C & {
    /** Translation function attached to the context */
    t: GrullyI18nTranslateFunction
    /** Typed API instance with i18n helpers */
    api: GrullyI18nApiFlavor<C['api']>
    i18n: GrullyI18nLocalesInfo & {
        /**
         * Current language code
         */
        languageCode: string
        /**
         * Changes the language for the current context (and updates session if available)
         * @returns Applied language code (falls back to `defaultLocale` for unknown locales)
         */
        setLanguage: GrullyI18nSetLanguageFunction
    }
}

/** Expected shape of session data that contains the user's language preference */
export type GrullyI18nSessionData = {
    languageCode: string
}
/** Extended grammy context with i18n capabilities */
export type GrullyI18nContext = GrullyI18nFlavor<Context>

export type GrullyI18nErrorPhase = 'init' | 'scan' | 'compile' | 'render' | 'missing'

export type GrullyI18nErrorInfo = {
    /** Translation key, or an empty string for initialization/scan errors */
    key: string
    /** Language code, or an empty string for initialization/scan errors */
    lang: string
    /** Where the error happened */
    phase: GrullyI18nErrorPhase
    /** Related file path when available */
    file?: string
}

export type GrullyI18nOptions = {
    /**
     * Root folder containing locale subdirectories
     */
    folder: string
    /**
     * Fallback language code
     */
    defaultLocale: string
    /**
     * Plugin configuration for customizing how translation files are compiled and rendered. You can use `@grully/i18n-pug` or other
     */
    plugin: GrullyI18nPlugin
    /**
     * Use for production - true, for development - false
     * @default true
     */
    needCache?: boolean
    /**
     * @default false
     */
    isDebug?: boolean
    /**
     * Key's separator
     * @example 
     * ```typescript
        // separator = '/'
        ctx.t('folder/key')
        // separator = '.'
        ctx.t('folder.key')
     * ```
     * @default '/'
     */
    separator?: string
    /**
     * Error hook. Receives initialization, scan, compile, render, and missing-translation errors.
     * Errors are reported here instead of crashing the middleware or translation call.
     * @default if(isDebug) console.error(...)
     */
    onError?: (error: unknown, info: GrullyI18nErrorInfo) => void
}

/**
 * Plugin configuration for customizing how translation files are compiled and rendered. 
 * 
 * You can use `@grully/i18n-pug` or other plugin
 */
export type GrullyI18nPlugin = {
    /**
     * Optional initialization function, calls on bootstrap
     */
    init?: (options: GrullyI18nInitOptions) => void
    /** Compilation function – returns a function that can be called later with variables */
    compile: (options: GrullyI18nCompileOptions) => GrullyI18nCompileFunction
    /** Renders a template immediately (used when `needCache` is false or for fallback) */
    render: (options: GrullyI18nRenderOptions) => string
    /** File extension of translation files (e.g., "pug", "html") */
    extension: string
}

export type GrullyMiddleware<C extends GrullyI18nContext> = MiddlewareObj<C> & {
    /** Static i18n information */
    i18n: GrullyI18nLocalesInfo
    /**
     * Binds this i18n instance to a grammY `Api` instance.
     * Useful when several bots with different i18n configurations share one process.
     */
    bindApi: <A extends Api>(api: A) => GrullyI18nApiFlavor<A>
}