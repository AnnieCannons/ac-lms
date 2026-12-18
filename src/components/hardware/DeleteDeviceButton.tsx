'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { deleteHardwareDevice } from '@/lib/hardware-actions'

/** "Delete device" at the bottom of a device page, for one added by mistake. Staff only. */
export default function DeleteDeviceButton({ deviceId, tag, withStudent }: { deviceId: string; tag: string; withStudent: boolean }) {
  const router = useRouter()
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function remove() {
    if (withStudent) {
      setError('This device is with a student. Receive it back (or delete the other copy) before deleting it.')
      return
    }
    if (!window.confirm(`Delete ${tag} permanently? Its history and plans are deleted too. This can't be undone.`)) return
    setBusy(true)
    setError(null)
    const res = await deleteHardwareDevice(deviceId)
    setBusy(false)
    if (!res.ok) { setError(res.error); return }
    router.push('/instructor/hardware?tab=devices')
    router.refresh()
  }

  return (
    <div className="flex flex-col items-end gap-1">
      <button
        type="button"
        onClick={remove}
        disabled={busy}
        className="text-sm font-semibold text-muted-text hover:text-red-600 disabled:opacity-60"
      >
        {busy ? 'Deleting…' : 'Delete device'}
      </button>
      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
    </div>
  )
}
