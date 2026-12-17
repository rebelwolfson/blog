import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { appendFileSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs'

async function checkCandidate(path, content, env) {
  const { parse } = await import('yaml')
  if (parse(readFileSync(path.replace(/manifest\.yaml$/, 'meta.yaml'), 'utf8'))?.discussion)
    throw Error('Article already has a discussion')
  // Only materialize the one trusted addition on the checked-out main commit.
  writeFileSync(path, content, { flag: 'wx' })
  try {
    const { PATH, HOME, SITE_URL, IV_RHASH, GOATCOUNTER_CODE } = env
    execFileSync('npm', ['run', 'check'], {
      stdio: 'inherit',
      env: { PATH, HOME, SITE_URL, IV_RHASH, GOATCOUNTER_CODE, CI: 'true' },
    })
  } finally {
    unlinkSync(path)
  }
}

export async function autoMerge({ item, number, head, sha }, api, env, check = checkCandidate) {
  if (!sha || env.TELEGRAM_AUTO_MERGE !== 'true' || env.DRY_RUN !== 'false' || env.GITHUB_REF !== 'refs/heads/main')
    return
  const { slug, locale, path, discussion, url } = item
  const channel = env.TELEGRAM_CHANNEL.replace(/^@/, '')
  const id = discussion.split('/').pop()
  if (
    !/^[a-z0-9-]+$/.test(slug) ||
    !/^[a-z]{2}(-[A-Z]{2})?$/.test(locale) ||
    path !== 'posts/' + slug + '/' + locale + '/manifest.yaml' ||
    url !== new URL(locale + '/' + slug + '/', env.SITE_URL).href ||
    !/^[1-9]\d*$/.test(id) ||
    discussion !== 'https://t.me/' + channel + '/' + id
  )
    throw Error('Unexpected discussion target')

  const endpoint = 'pulls/' + number
  const content = 'discussion: ' + discussion + '\n'
  const blob = createHash('sha1')
    .update('blob ' + Buffer.byteLength(content) + '\0' + content)
    .digest('hex')
  async function verify() {
    const pr = await api(endpoint)
    if (
      pr.state !== 'open' ||
      pr.draft !== false ||
      pr.user?.login !== 'github-actions[bot]' ||
      pr.user.type !== 'Bot' ||
      pr.base?.repo?.full_name !== env.GITHUB_REPOSITORY ||
      pr.head?.repo?.full_name !== env.GITHUB_REPOSITORY ||
      pr.base.ref !== 'main' ||
      pr.base.sha !== env.GITHUB_SHA ||
      pr.head.ref !== head ||
      pr.head.sha !== sha ||
      pr.changed_files !== 1 ||
      pr.commits !== 1
    )
      throw Error('PR requires manual review')
    const files = await api(endpoint + '/files?per_page=2')
    if (files.length !== 1 || files[0].status !== 'added' || files[0].filename !== path || files[0].sha !== blob)
      throw Error('Unexpected manifest diff')
  }
  await verify()
  await check(path, content, env)
  await verify()
  if ((await api('git/ref/heads/main')).object.sha !== env.GITHUB_SHA) throw Error('main changed during verification')
  const result = await api(endpoint + '/merge', { merge_method: 'squash', sha }, false, 'PUT')
  if (!result.merged) throw Error('GitHub declined merge')
  appendFileSync(env.GITHUB_OUTPUT, 'merged=true\n')
  console.log('Merged PR', number, result.sha)
}
