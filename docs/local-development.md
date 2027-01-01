# Local development and package verification

[Back to overview](../README.md)

The SDK is built from this standalone source repository. It uses the official Algolia v5 Lite client as a peer dependency. Source, compiled JavaScript, declarations and source maps are included in the tarball. The release tarball is hosted by Surge; npm registry publication is separate and is not yet available.

Install development dependencies and verify source/build output:

```sh
npm ci
npm test
npm run build
npm pack --dry-run
```

To build a local package tarball, run:

```sh
npm pack
```

In a separate test application, install the resulting tarball (the name below is for version 0.3.1):

```sh
npm install /path/to/getsurge-sdk-0.3.1.tgz
```

Use ordinary package imports from the [integration guides](../README.md#integrate-with-your-stack). This validates the packaged JavaScript and type declarations, rather than importing raw TypeScript directly from the repository. Do not commit tarballs, credentials, or customer data. A local tarball build is not a published npm release.

