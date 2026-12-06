process.env.EXPO_PUBLIC_API_BASE_URL = 'https://api.cloudpath.test'
process.env.EXPO_PUBLIC_WEB_ORIGIN = 'https://cloudpath.test'
;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true
jest.mock('react-native-safe-area-context', () => jest.requireActual('react-native-safe-area-context/jest/mock').default)
