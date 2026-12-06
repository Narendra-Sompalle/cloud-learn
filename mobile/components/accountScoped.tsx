import type { ComponentType } from 'react'
import { useAuth } from '@/contexts/AuthContext'
/** Clear local personal state synchronously when the authenticated account changes. */
export function accountScoped<Props extends object = object>(Screen: ComponentType<Props>) {
  return function AccountScreen(props: Props) {
    const { user } = useAuth()
    return <Screen key={user?.id ?? 'guest'} {...props}/>
  }
}
