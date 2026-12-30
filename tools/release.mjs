import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { collectRepoPluginEntry, publishPluginToCatalog } from './market-index.mjs'

const SEMVER_RE = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?$/

function parseSemver(version) {
  if (typeof version !== 'string') return null
  const match = SEMVER_RE.exec(version)
  if (!match) return null
  return {
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3]),
    pre: match[4] ?? '',
  }
}

/**
 * Compute the next package version from a SemVer bump kind or explicit SemVer string.
 * @param {string} current
 * @param {string} target
 * @returns {string}
 */
export function bumpVersion(current, target = 'patch') {
  const parsed = parseSemver(current)
  if (!parsed) {
    throw new Error(`Invalid current version in package.json: ${current}`)
  }
  if (target === 'patch') {
    return `${parsed.major}.${parsed.minor}.${parsed.patch + 1}`
  }
  if (target === 'minor') {
    return `${parsed.major}.${parsed.minor + 1}.0`
  }
  if (target === 'major') {
    return `${parsed.major + 1}.0.0`
  }
  if (!parseSemver(target)) {
    throw new Error(`Invalid release target "${target}". Use patch, minor, major, or MAJOR.MINOR.PATCH[-prerelease].`)
  }
  return target
}

/**
 * Parse CLI arguments passed to `tools/release.mjs`.
 * @param {readonly string[]} argv
 */
export function parseReleaseArgs(argv) {
  let target
  let message
  let dryRun = false
  let push = true
  let help = false

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (arg === '--') continue
    if (arg === '-h' || arg === '--help') {
      help = true
    } else if (arg === '--dry-run') {
      dryRun = true
    } else if (arg === '--no-push') {
      push = false
    } else if (arg === '-m' || arg === '--message') {
      const next = argv[i + 1]
      if (next === undefined) {
        throw new Error(`Missing commit message after ${arg}`)
      }
      message = next
      i++
    } else if (arg.startsWith('--message=')) {
      message = arg.slice('--message='.length)
    } else if (arg.startsWith('-')) {
      throw new Error(`Unknown option: ${arg}`)
    } else if (target === undefined) {
      target = arg
    } else {
      throw new Error(`Unexpected extra argument: ${arg}`)
    }
  }

  return {
    target: target ?? 'patch',
    message,
    dryRun,
    push,
    help,
  }
}

function run(command, args, options = {}) {
  return execFileSync(command, args, {
    encoding: 'utf8',
    stdio: options.capture ? ['ignore', 'pipe', 'pipe'] : 'inherit',
  })
}

function printHelp() {
  console.log(`Usage: npm run release [-- <patch|minor|major|version>] [options]

Options:
  -m, --message <text>  Custom git commit message (default: "release: v<version>")
      --dry-run         Preview the release without modifying files, committing, or pushing
      --no-push         Commit locally without pushing to origin main
  -h, --help            Show this help message`)
}

function replacePackageVersion(raw, currentVersion, nextVersion) {
  const versionLineRe = /^([ \t]*"version"[ \t]*:[ \t]*")([^"]+)(")/m
  const match = versionLineRe.exec(raw)
  if (!match || match[2] !== currentVersion) {
    throw new Error('Could not locate matching "version" field in package.json')
  }
  return raw.replace(versionLineRe, `$1${nextVersion}$3`)
}

function main() {
  const options = parseReleaseArgs(process.argv.slice(2))
  if (options.help) {
    printHelp()
    return
  }

  const branch = run('git', ['symbolic-ref', '--short', 'HEAD'], { capture: true }).trim()
  if (branch !== 'main') {
    throw new Error(`Releases must run on the "main" branch (current: "${branch}").`)
  }

  const pkgPath = new URL('../package.json', import.meta.url)
  const rawPkg = readFileSync(pkgPath, 'utf8')
  const pkg = JSON.parse(rawPkg)
  const currentVersion = pkg.version
  const nextVersion = bumpVersion(currentVersion, options.target)
  const commitMessage = options.message ?? `release: v${nextVersion}`
  const versionChanged = nextVersion !== currentVersion

  if (options.dryRun) {
    const status = run('git', ['status', '--short'], { capture: true }).trim()
    console.log(`[dry-run] Package: ${pkg.name}`)
    console.log(`[dry-run] Version: ${currentVersion} -> ${nextVersion}${versionChanged ? '' : ' (unchanged)'}`)
    console.log(`[dry-run] Commit:  ${commitMessage}`)
    console.log(`[dry-run] Push:    ${options.push ? 'origin main' : 'skipped (--no-push)'}`)
    console.log(`[dry-run] Working tree:\n${status || '(clean)'}`)
    return
  }

  if (versionChanged) {
    writeFileSync(pkgPath, replacePackageVersion(rawPkg, currentVersion, nextVersion), 'utf8')
  }

  try {
    run('npm', ['run', 'test:unit'])
  } catch (error) {
    if (versionChanged) {
      writeFileSync(pkgPath, rawPkg, 'utf8')
      console.error(`Restored package.json version to ${currentVersion} after verification failed.`)
    }
    throw error
  }

  run('git', ['add', '-A'])
  try {
    execFileSync('git', ['diff', '--cached', '--quiet'], { stdio: 'ignore' })
    throw new Error('No staged changes to commit.')
  } catch (error) {
    if (error instanceof Error && error.message === 'No staged changes to commit.') {
      throw error
    }
  }

  run('git', ['commit', '-m', commitMessage])

  if (options.push) {
    run('git', ['push', 'origin', 'main'])
    console.log(`Released v${nextVersion} to origin/main.`)
    try {
      const repoRoot = fileURLToPath(new URL('..', import.meta.url))
      const entry = collectRepoPluginEntry(repoRoot)
      const published = publishPluginToCatalog(entry, { repoDir: repoRoot })
      console.log(published.updated
        ? `Updated DSH plugin catalog: ${published.indexUrl}`
        : `DSH plugin catalog is already up to date (${published.indexUrl}).`)
    } catch (error) {
      console.warn(`Warning: failed to update DSH plugin index automatically: ${error instanceof Error ? error.message : String(error)}`)
      console.warn('Retry manually with: node tools/market-index.mjs --publish')
    }
  } else {
    console.log(`Committed v${nextVersion} locally (--no-push). Push origin main when ready to release.`)
  }
}

const isMain = process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href
if (isMain) {
  try {
    main()
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error))
    process.exitCode = 1
  }
}
