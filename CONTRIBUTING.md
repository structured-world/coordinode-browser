# Contributing to CoordiNode Browser

## Build and test

Use Node.js 26, npm and the Protocol Buffers compiler (`protoc`). From the
repository root, initialize the protocol definitions and install dependencies.

```sh
git submodule update --init contracts
npm ci
npm run check
npm run build
```

The check and build commands generate the RPC clients. The build also
checks Vue and TypeScript types. Use `npm run dev` for local development.
For browser tests, follow the [test database setup](README.md#verify).
Use a disposable database because the tests write data.

Run `npm run pack:component` to build the installable Quasar component.
To build the Rust bridge with the panel, install stable Rust and run
these commands in order.

```sh
npm run build:panel
cargo +stable build --manifest-path bridge/Cargo.toml --features panel
```

## Pull requests

Open a pull request against `main`. Describe the change and how you
tested it. The squash commit uses the PR title and body. Use a
Conventional Commit title and mark breaking changes with `!` after
the type or scope, or a `BREAKING CHANGE:` footer in the body.

## Contributor License Agreement (CLA)

Before a first pull request can be merged, you sign the Structured World Contributor License Agreement once, at <https://sw.foundation/cla>. It covers every repository of the organisation and takes a minute: sign in with GitHub, confirm your e-mail address, sign. The `CLA` status on your pull request then turns green by itself.

You keep the copyright in your contribution. If you contribute as part of your job, your employer may also need to sign the corporate agreement; the page above explains when.
