import * as UI from '../components/ui'
import * as Layout from '../components/layout'
import * as Client from '../api/client'
import * as Theme from '../hooks/useTheme'

export * from '../components/ui'
export * from '../components/layout'
export * from '../api/client'
export * from '../hooks/useTheme'

export const SDK_VERSION = '1.0.0'

const sdkBundle = {
  SDK_VERSION,
  ...UI,
  ...Layout,
  ...Client,
  ...Theme,
}

if (typeof window !== 'undefined') {
  window.__STUDIOOS_SDK__ = sdkBundle
}

export default sdkBundle
