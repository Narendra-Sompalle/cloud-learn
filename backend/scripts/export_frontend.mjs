import { pathToFileURL } from 'node:url'
const modulePath = process.argv[2]
const mod = await import(pathToFileURL(modulePath))
const journeysPath = process.argv[3]
const journeyMod = await import(pathToFileURL(journeysPath))
const awsPath = process.argv[4]
const awsMod = await import(pathToFileURL(awsPath))
const microsoftPath = process.argv[5]
const microsoftMod = await import(pathToFileURL(microsoftPath))
process.stdout.write(JSON.stringify({
  certifications: mod.certifications,
  journeys: journeyMod.certificationJourneys,
  awsCredentialGroups: awsMod.awsCredentialGroups,
  retiredAwsCredentials: awsMod.retiredAwsCredentials,
  awsCredentialAreas: awsMod.awsCredentialAreas,
  microsoftCredentialGroups: microsoftMod.microsoftCredentialGroups,
  retiredMicrosoftExams: microsoftMod.retiredMicrosoftExams,
  retiringMicrosoftExams: microsoftMod.retiringMicrosoftExams,
}))
