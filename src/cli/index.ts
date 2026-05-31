import { Command } from 'commander'
import { buildApk, ProgressCallback } from '../lib/build'
import { getKeyProperties, saveKeyProperties, createKeystore, verifyKeystore, Keystore } from '../lib/signer'
import { getDataDir } from '../lib/files'
import { getJavaPaths } from '../lib/java'
import { detectPlatform, setupSource, setupTemplate } from '../lib/setup'
import { doctor } from '../lib/doctor'

import pkg from '../../package.json'

const C = {
  reset: '\x1b[0m',
  red: '\x1b[91m',
  green: '\x1b[92m',
  yellow: '\x1b[93m',
  cyan: '\x1b[96m',
  gray: '\x1b[90m',
  bold: '\x1b[1m'
}

function color(text: string, ...codes: string[]): string {
  return codes.join('') + text + C.reset
}

const progressCallback: ProgressCallback = (data) => {
  const sc: Record<string, string> = {
    INITIALIZING: '\x1b[94m',
    RUNNING: '\x1b[96m',
    WARNING: '\x1b[93m',
    ERROR: '\x1b[91m',
    COMPLETED: '\x1b[92m'
  }
  process.stderr.write(`\r${sc[data.stage] ?? ''}[${data.stage}] ${data.percentage}%${C.reset}`)
  if (data.stage === 'COMPLETED' || data.stage === 'ERROR') {
    process.stderr.write('\n')
  }
}

const program = new Command()

program
  .name(pkg.name)
  .version(pkg.version)
  .option('--data-dir <path>', 'Tools and templates directory', getDataDir())
  .hook('preAction', (thisCmd) => {
    const opts = thisCmd.optsWithGlobals()
    process.env.WEBGAL_APK_DATA_DIR = opts.dataDir
  })

function resolveDataDir(): string {
  return process.env.WEBGAL_APK_DATA_DIR ?? getDataDir()
}

const buildCmd = program
  .command('build')
  .description('Build APK from WebGAL project using source code modification or template injection')

buildCmd
  .command('source')
  .argument('<projectPath>', 'Path to WebGAL project directory')
  .argument('<outputPath>', 'Output directory for the built APK')
  .argument('<keyPropertiesPath>', 'Path to key properties file')
  .option('--template-engine <path>', 'Path to WebGAL engine directory (optional for source build)')
  .action(async (projectPath, outputPath, kpPath, options) => {
    const dataDir = resolveDataDir()
    const result = await buildApk(
      'source',
      projectPath, outputPath, kpPath, dataDir,
      options.templateEngine, progressCallback
    )
    if (result.success) {
      console.log(color('\nBuild successful!', C.green))
      if (result.path) console.log(color('Output: ' + result.path, C.cyan))
    } else {
      console.error(color('\nBuild failed: ' + result.message, C.red))
      process.exit(1)
    }
  })

buildCmd
  .command('template')
  .argument('<projectPath>', 'Path to WebGAL project directory')
  .argument('<outputPath>', 'Output directory for the built APK')
  .argument('<keyPropertiesPath>', 'Path to key properties file')
  .requiredOption('--template-engine <path>', 'Path to WebGAL engine directory')
  .action(async (projectPath, outputPath, kpPath, options) => {
    const dataDir = resolveDataDir()
    const result = await buildApk(
      'template',
      projectPath, outputPath, kpPath, dataDir,
      options.templateEngine, progressCallback
    )
    if (result.success) {
      console.log(color('\nBuild successful!', C.green))
      if (result.path) console.log(color('Output: ' + result.path, C.cyan))
    } else {
      console.error(color('\nBuild failed: ' + result.message, C.red))
      process.exit(1)
    }
  })

const keystoreCmd = program
  .command('keystore')
  .description('Manage keystore for signing APKs')

keystoreCmd
  .command('create')
  .argument('<keyPropertiesPath>', 'Path to key properties file')
  .requiredOption('--store-file <path>', 'Keystore file path')
  .requiredOption('--store-password <pwd>', 'Store password (min 6 chars)')
  .requiredOption('--key-alias <name>', 'Key alias')
  .requiredOption('--key-password <pwd>', 'Key password (min 6 chars)')
  .requiredOption('--cn <name>', 'First and last name')
  .option('--validity <years>', 'Validity in years', '25')
  .option('--ou <unit>', 'Organizational unit', '')
  .option('--o <org>', 'Organization', '')
  .option('--l <city>', 'City or locality', '')
  .option('--st <state>', 'State or province', '')
  .option('--c <code>', 'Country code (2 letters)', '')
  .action(async (kpPath, options) => {
    const dataDir = resolveDataDir()
    if (options.storePassword.length < 6) {
      console.error(color('Store password must be at least 6 characters', C.red))
      process.exit(1)
    }
    if (options.keyPassword.length < 6) {
      console.error(color('Key password must be at least 6 characters', C.red))
      process.exit(1)
    }
    const { keytoolPath } = await getJavaPaths(dataDir)
    if (!keytoolPath) {
      console.error(color('JDK not found. Run "webgal-apk-build-tool setup" first.', C.red))
      process.exit(1)
    }
    const ks: Keystore = {
      storeFile: options.storeFile,
      storePassword: options.storePassword,
      keyAlias: options.keyAlias,
      keyPassword: options.keyPassword,
      validity: Number(options.validity),
      dname: {
        firstAndLastName: options.cn,
        organizationalUnit: options.ou || undefined,
        organization: options.o || undefined,
        cityOrLocality: options.l || undefined,
        stateOrProvince: options.st || undefined,
        countryCode: options.c || undefined
      }
    }
    console.log(color('Creating keystore...', '\x1b[94m'))
    const result = await createKeystore(keytoolPath, ks, true)
    if (!result) {
      console.error(color('Failed to create keystore', C.red))
      process.exit(1)
    }
    console.log(color('Keystore created successfully!', C.green))
    console.log('  Store File:', ks.storeFile)
    await saveKeyProperties(kpPath, result)
    console.log(color('Keystore properties saved.', C.green))
  })

keystoreCmd
  .command('verify')
  .argument('<keyPropertiesPath>', 'Path to key properties file')
  .action(async (kpPath) => {
    const dataDir = resolveDataDir()
    const { keytoolPath } = await getJavaPaths(dataDir)
    if (!keytoolPath) {
      console.error(color('JDK not found. Run "webgal-apk-build-tool setup" first.', C.red))
      process.exit(1)
    }
    const ks = await getKeyProperties(kpPath)
    if (!ks || !ks.storeFile) {
      console.error(color('Failed to read key properties from: ' + kpPath, C.red))
      process.exit(1)
    }
    console.log(color('Verifying keystore...', '\x1b[94m'))
    const result = await verifyKeystore(keytoolPath, kpPath, ks)
    if (result.valid) {
      console.log(color('Keystore verification passed!', C.green))
    } else {
      for (const err of result.errors) {
        console.error(color('  ' + err, C.red))
      }
      console.error(color('Keystore verification failed.', C.red))
      process.exit(1)
    }
  })

const setupCmd = program
  .command('setup')
  .description('Download dependencies and templates needed for building APKs')

setupCmd
  .command('source')
  .description('Download dependencies needed for source build (JDK only)')
  .action(async () => {
    const dataDir = resolveDataDir()
    const platform = detectPlatform()
    console.log(color('Setting up source build dependencies in: ' + dataDir, '\x1b[94m'))
    await setupSource(dataDir, platform)
    console.log(color('Setup complete!', C.green))
  })

setupCmd
  .command('template')
  .description('Download all dependencies needed for template build (APKEditor, uber-apk-signer, template APK, JDK)')
  .action(async () => {
    const dataDir = resolveDataDir()
    const platform = detectPlatform()
    console.log(color('Setting up template build dependencies in: ' + dataDir, '\x1b[94m'))
    await setupTemplate(dataDir, platform)
    console.log(color('Setup complete!', C.green))
  })

program
  .command('doctor')
  .description('Check data directory for required tools and templates')
  .action(async () => {
    const dataDir = resolveDataDir()
    const branches = await doctor(dataDir)
    let allOk = true
    for (const branch of branches) {
      console.log(color(branch.title, C.bold))
      for (const r of branch.items) {
        const icon = r.ok ? '\x1b[92m\u2713' : '\x1b[91m\u2717'
        const status = r.ok ? color('found', C.green) : color('missing', C.red)
        console.log(`  ${icon} ${r.name} ${status} (${r.path})${C.reset}`)
        if (!r.ok) allOk = false
      }
      console.log()
    }
    if (allOk) {
      console.log(color('All dependencies are ready.', C.green))
    } else {
      console.log(color('Some dependencies are missing. Run "setup" to download them.', C.yellow))
    }
  })

program.parseAsync(process.argv).catch((err) => {
  console.error(color('Error: ' + (err instanceof Error ? err.message : String(err)), C.red))
  process.exit(1)
})
