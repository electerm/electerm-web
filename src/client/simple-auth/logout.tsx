import { auto } from '@electerm/manate/react'
import {
  LogoutOutlined
} from '@ant-design/icons'
import './logout.styl'

export default auto(function Logout (props: { store: WebStore }) {
  const handleLogout = async () => {
    try {
      await window.api.fetch('/api/logout', { method: 'POST' })
      window.api.sessionEnded()
    } catch (error) {
      props.store.onError(error)
    }
  }

  if (!props.store.logined || !window.et.authEnabled) {
    return null
  }

  return (
    <div className='logout-icon'>
      <LogoutOutlined
        className='pointer font16 control-icon iblock'
        onClick={handleLogout}
      />
    </div>
  )
})
