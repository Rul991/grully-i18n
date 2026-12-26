# @grully/i18n

A file-based i18n plugin for [grammY](https://grammy.dev/) Telegram bots. Each translation is a template file under `locales/<language>/`, rendered by plain text, Pug, Nunjucks, RMU, or your own renderer. You can change the template engine without changing `ctx.t()` calls in bot handlers.

- **File-based locale layout.** Every language is a folder under `locales/`; every translation key is a file, and nested folders form keys such as `start/start`. The key separator is configurable and defaults to `/`.
- **Pluggable renderer.** Official plugins cover Pug, Nunjucks, and RMU. A custom plugin only needs `extension`, `compile`, and `render`, plus an optional `init`.
- **Optional precompilation cache.** `needCache` defaults to `true`. With `needCache: false`, templates render from disk on each call, which is useful while editing translations in development.
- **Locale selection and fallback.** The middleware picks the first known locale from `ctx.session.languageCode`, then `ctx.from.language_code`, then `defaultLocale`. Missing keys, compile errors, and render failures fall back to `defaultLocale`, then to the `{{ key }}` placeholder.
- **Errors go to `onError`.** Initialization, folder scan, compile, render, and missing-translation errors are passed to `onError(error, { key, lang, phase, file? })` instead of crashing the app. This includes cache-mode compile errors.
- **Language switching and API helpers.** `ctx.i18n.setLanguage(lang)` updates the current context and session. `ctx.api.t()` and `bot.api.t()` render templates directly through grammY's `Api`.
- **Explicit TypeScript flavors.** `GrullyI18nFlavor` types `ctx.t` and `ctx.i18n`; `GrullyI18nApiFlavor` types `ctx.api` and `bot.api`, following the `@grammyjs/files` pattern.

```typescript
// locales/en/start/start.pug: p Hi, #{name}!
bot.use(i18n({ folder: 'locales', defaultLocale: 'en', plugin: i18nPug() }))

bot.command('start', async ctx => {
    await ctx.reply(ctx.t('start/start', { name: 'Ann' })) //=> "<p>Hi, Ann!</p>"
})
```

## Contents

- [Getting started](#getting-started)
- [Options](#options)
- [Context and API](#context-and-api)
- [Official plugins](#official-plugins)

## Getting started

Install grammY, the core package, and one renderer plugin:

```bash
npm install grammy @grully/i18n @grully/i18n-pug
```

You can use `@grully/i18n-nunjucks` or `@grully/i18n-rmu` instead of `@grully/i18n-pug`.

Create one file per translation key. The path below the language folder becomes the key:

`locales/en/start/start.pug`:

```pug
p Hi, #{name}!
```

`locales/ru/start/start.pug`:

```pug
p Привет, #{name}!
```

Connect the middleware in your bot:

```typescript
import { Api, Bot, session, type Context, type SessionFlavor } from "grammy"
import i18n, {
    type GrullyI18nApiFlavor,
    type GrullyI18nFlavor,
    type GrullyI18nSessionData,
} from "@grully/i18n"
import i18nPug from "@grully/i18n-pug"

type BotContext = GrullyI18nFlavor<Context & SessionFlavor<GrullyI18nSessionData>>
type BotApi = GrullyI18nApiFlavor<Api>

const bot = new Bot<BotContext, BotApi>(process.env.TOKEN!)

bot.use(session({
    initial: () => ({ languageCode: "en" }),
}))

bot.use(i18n<BotContext>({
    folder: "locales",
    defaultLocale: "en",
    plugin: i18nPug(),
}))

bot.command("start", async ctx => {
    await ctx.reply(ctx.t("start/start", { name: ctx.from?.first_name }))
})

bot.command("set_lang", async ctx => {
    const lang = ctx.match || "en"
    const applied = ctx.i18n.setLanguage(lang)

    await ctx.reply(applied)
})

bot.start()
```

If your templates return HTML, enable HTML parse mode on outgoing messages, for example with an API transformer:

```typescript
bot.api.config.use((prev, method, payload, abort) => {
    return prev(method, { ...payload, parse_mode: "HTML" }, abort)
})
```

## Options

| Option | Default | Description |
| --- | --- | --- |
| `folder` | required | Root folder with language subdirectories |
| `defaultLocale` | required | Fallback language code |
| `plugin` | required | Renderer plugin (`@grully/i18n-pug`, `@grully/i18n-nunjucks`, `@grully/i18n-rmu`, or custom) |
| `needCache` | `true` | Compile templates at startup; `false` renders from disk on every call |
| `isDebug` | `false` | Log render errors to the console when `onError` is not set |
| `separator` | `"/"` | Separator used in keys, e.g. `start/start` or `start.start` |
| `onError` | none | `(error, { key, lang, phase, file? }) => void` hook for init, scan, compile, render, and missing-translation errors |

## Context and API

- `ctx.t(key, vars?)` renders a key in the language selected for the update.
- `ctx.i18n.languageCode` is the active language for the update.
- `ctx.i18n.setLanguage(lang)` writes to `ctx.session.languageCode` when session middleware is installed, updates `ctx.i18n.languageCode` and `ctx.t` for the current handler, and returns the applied language. Unknown locales fall back to `defaultLocale`.
- `ctx.i18n.locales`, `ctx.i18n.availableLanguages`, and `ctx.i18n.defaultLocale` expose the loaded locale dictionary, language list, and fallback locale.
- `bot.api.t(key, vars?, lang?)` and `ctx.api.t(key, vars?, lang?)` render a template through grammY `Api`. When `lang` is omitted, `defaultLocale` is used.
- `bot.api.i18n` and `ctx.api.i18n` expose `{ locales, availableLanguages, defaultLocale }`.
- `i18nMiddleware.bindApi(api)` explicitly binds an i18n instance to an `Api` instance. It is optional for a single bot and useful when several bots with different i18n configurations run in one process.

Type the API explicitly by passing the second generic to `Bot`:

```typescript
type BotApi = GrullyI18nApiFlavor<Api>
type MyBot = Bot<BotContext, BotApi>
```

## Official plugins

- [@grully/i18n-pug](https://www.npmjs.com/package/@grully/i18n-pug): Pug templates
- [@grully/i18n-nunjucks](https://www.npmjs.com/package/@grully/i18n-nunjucks): Nunjucks templates
- [@grully/i18n-rmu](https://www.npmjs.com/package/@grully/i18n-rmu): Rul MarkUp templates
