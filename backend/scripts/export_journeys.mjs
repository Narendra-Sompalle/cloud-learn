import { pathToFileURL } from 'node:url'

const modulePath = process.argv[2]
const mod = await import(pathToFileURL(modulePath))
process.stdout.write(JSON.stringify(mod.certificationJourneys))
