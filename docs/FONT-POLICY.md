# Brand font policy

Approved church brand fonts are **Martti** and **Aptos**. They are downloaded or
restored by the deployment pipeline into `FONT_DIR` and the studio font
directory at deploy/runtime. Fonts are never committed to this repository,
copied into the render-service image, or uploaded to a general-purpose asset
bucket as part of application code.

## Source and licensing rules

An approved font is eligible for deployment only when:

1. Its licence permits the production use, the machines/servers it will run on,
   and browser embedding into rendered PNG/video output.
2. The responsible maintainer has recorded the licence or entitlement, source,
   version, permitted users/hosts, and renewal or review date in the private
   inventory.
3. The deployment artifact is obtained from the approved private source (not
   from an application source-code repository or an arbitrary web download).
4. Files are scanned and checksummed before deployment. The expected checksum is
   checked by the deployment pipeline.
5. The file name remains stable after approval. Render-service family names come
   from the filename without its extension.
6. Fonts absent from the runtime mount are not silently substituted in a
   production export. A missing requested font must make the render request fail
   so operators can correct the deployment.

Do not assume that a desktop or webfont licence covers server-side conversion.
If the licence is unclear, stop deployment and obtain confirmation from the
licence owner. Keep the licence itself outside public repositories if its terms
do not permit redistribution.

## Approved font register template

Complete one row for every deployed file. This table records policy; do not
paste font binaries, access credentials, or private licence text into this file.

| Brand family | Weight/style | Runtime filename | Version | SHA-256 | Approved source/reference | Licence scope and private record | Approved hosts/output | Review date | Owner |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Martti | _required variants_ | _exact filename_ |  |  |  |  |  |  |  |
| Aptos | _required variants_ | _exact filename_ |  |  |  |  |  |  |  |

Use additional rows when one family is deployed as multiple static files. The
render-service must receive the family spelling used by document text layers.

## Deployment layout

The render service receives a read-only directory through `FONT_DIR` (default
container path `/data/fonts`). The studio receives the same approved release in
its separately managed font directory and should load only the HTTP/CSS endpoint
configured by the host application. Do not commit fallback copies to either app.

An example private deployment layout is:

```text
/srv/studio/fonts/
  Martti-Regular.ttf
  Martti-Bold.ttf
  Aptos-Regular.ttf
  Aptos-Bold.ttf
```

These names are examples, not a bundled inventory. Keep the deployed names and
the approved register in lockstep. Mount the directory read-only:

```text
FONT_DIR=/data/fonts
```

The image build must not download fonts. A CI secret or deploy credential may be
used to retrieve the approved release at deployment time, but secrets must not
be copied into an image layer or logged.

## Change procedure

1. Obtain licence/entitlement approval and identify the expected source.
2. Record the family, styles, filenames, version, checksum, source, permitted
   hosts, permitted output, owner, and review date in the private inventory.
3. Build and scan a versioned private font release artifact outside git.
4. Deploy it to the studio font directory and render-service `FONT_DIR` in the
   same release window.
5. Verify a browser render using each approved family and weight. Confirm a
   non-approved family fails rather than being substituted.
6. Keep the previous release available for rollback.
7. On licence expiry or revocation, remove the font from both runtime locations
   and from any distributable cache according to the private retention policy.

## Release checklist

- [ ] Martti and Aptos licence/entitlement coverage is recorded and current.
- [ ] Exact runtime filenames produce the family names expected by documents.
- [ ] Every deployed binary matches the approved SHA-256 checksum.
- [ ] Fonts came from the approved private source during deployment, not the
      image build.
- [ ] Render-service and studio mounts contain the same approved release.
- [ ] Mounts are read-only to the application and excluded from repository,
      image, log, and build-context artifacts.
- [ ] Browser and server-side smoke renders pass for regular/bold usage.
- [ ] Review dates, owners, and rollback artifacts are recorded.
