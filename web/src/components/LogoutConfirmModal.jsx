import React, { useState } from 'react'
import { LogOut } from 'lucide-react'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'

export default function LogoutConfirmModal({ isOpen, onClose, onConfirm }) {
  const [isLoggingOut, setIsLoggingOut] = useState(false)

  const handleConfirm = async () => {
    setIsLoggingOut(true)
    try {
      await new Promise((resolve) => setTimeout(resolve, 400))
      await onConfirm()
    } catch (err) {
      console.error('Logout error:', err)
      setIsLoggingOut(false)
    }
  }

  return (
    <Dialog open={isOpen} onOpenChange={(open) => { if (!open && !isLoggingOut) onClose() }}>
      <DialogContent className="max-w-sm overflow-hidden rounded-2xl border-border bg-card p-6" showCloseButton={!isLoggingOut}>
        <div className="pointer-events-none absolute top-0 left-1/2 h-1 w-48 -translate-x-1/2 bg-gradient-to-r from-transparent via-destructive/50 to-transparent blur-sm" />

        {isLoggingOut ? (
          <div className="space-y-5 py-4 text-center animate-in fade-in zoom-in-95 duration-200">
            <div className="relative mx-auto flex h-16 w-16 items-center justify-center">
              <div className="absolute inset-0 animate-pulse rounded-full border-4 border-destructive/20" />
              <div className="absolute inset-0 animate-spin rounded-full border-4 border-transparent border-t-destructive border-r-destructive/70" />
              <LogOut size={22} className="animate-pulse text-destructive" />
            </div>

            <div className="space-y-1.5">
              <h3 className="text-lg font-bold tracking-wide text-foreground">
                Logging out...
              </h3>
              <p className="mx-auto max-w-[240px] text-xs leading-relaxed text-muted-foreground">
                Securing your session and safely signing out...
              </p>
            </div>

            <div className="h-1 w-full overflow-hidden rounded-full bg-muted">
              <div className="h-full w-full animate-pulse bg-gradient-to-r from-destructive to-amber-500" />
            </div>
          </div>
        ) : (
          <div className="space-y-6">
            <DialogHeader className="items-center space-y-2 text-center">
              <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl border border-destructive/20 bg-destructive/10 text-destructive transition-transform duration-300 hover:scale-105">
                <LogOut size={26} />
              </div>
              <DialogTitle className="pt-1 text-center text-lg font-bold">
                Sign Out
              </DialogTitle>
              <DialogDescription className="text-center leading-relaxed">
                Are you sure you want to log out of your session?
              </DialogDescription>
            </DialogHeader>

            <DialogFooter className="flex-row gap-3 sm:justify-stretch">
              <Button
                type="button"
                variant="secondary"
                onClick={onClose}
                className="flex-1 rounded-xl font-semibold"
              >
                No, cancel
              </Button>
              <Button
                type="button"
                variant="destructive"
                onClick={handleConfirm}
                className="flex-1 rounded-xl font-semibold"
              >
                Yes, sign out
              </Button>
            </DialogFooter>
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}
