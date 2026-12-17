import { useEffect, useState } from 'react'
import { supabase } from '../services/supabase'
import { useAuth } from '../contexts/AuthContext'
import toast from 'react-hot-toast'
import {
  Bell, CheckCheck, Trash2, Download, UploadCloud,
  Share2, Info, Sparkles, X
} from 'lucide-react'

export default function NotificationsPage() {
  const { user } = useAuth()
  const [notifications, setNotifications] = useState([])
  const [loading, setLoading] = useState(true)
  const [filter, setFilter] = useState('all') // 'all' | 'unread'

  useEffect(() => {
    if (!user?.id) return
    loadNotifications()

    const channel = supabase
      .channel(`notifications-page-${user.id}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'notifications', filter: `user_id=eq.${user.id}` },
        () => loadNotifications(true)
      )
      .subscribe()

    const onSync = () => loadNotifications(true)
    window.addEventListener('neo-notifications-updated', onSync)

    return () => {
      supabase.removeChannel(channel)
      window.removeEventListener('neo-notifications-updated', onSync)
    }
  }, [user?.id])

  async function loadNotifications(silent = false) {
    if (!silent) setLoading(true)
    try {
      const { data, error } = await supabase
        .from('notifications')
        .select('*')
        .eq('user_id', user.id)
        .order('created_at', { ascending: false })
        .limit(100)
      if (error) throw error
      setNotifications(data || [])
    } catch (err) {
      if (!silent) toast.error('Failed to load notifications')
    } finally {
      if (!silent) setLoading(false)
    }
  }

  function broadcastSync(unread) {
    window.dispatchEvent(new CustomEvent('neo-notifications-updated', { detail: { unreadCount: unread } }))
  }

  async function markAsRead(notif) {
    if (notif.is_read) return
    const next = notifications.map(n => (n.id === notif.id ? { ...n, is_read: true } : n))
    setNotifications(next)
    broadcastSync(next.filter(n => !n.is_read).length)
    await supabase.from('notifications').update({ is_read: true }).eq('id', notif.id)
  }

  async function markAllRead() {
    const unread = notifications.filter(n => !n.is_read).length
    if (unread === 0) return
    setNotifications(prev => prev.map(n => ({ ...n, is_read: true })))
    broadcastSync(0)
    const { error } = await supabase
      .from('notifications')
      .update({ is_read: true })
      .eq('user_id', user.id)
      .eq('is_read', false)
    if (error) toast.error('Failed to mark all read')
    else toast.success('All notifications marked as read')
  }

  async function deleteOne(e, id) {
    e.stopPropagation()
    const next = notifications.filter(n => n.id !== id)
    setNotifications(next)
    broadcastSync(next.filter(n => !n.is_read).length)
    await supabase.from('notifications').delete().eq('id', id)
  }

  async function clearAll() {
    if (notifications.length === 0) return
    setNotifications([])
    broadcastSync(0)
    const { error } = await supabase.from('notifications').delete().eq('user_id', user.id)
    if (error) toast.error('Failed to clear notifications')
    else toast.success('All notifications cleared')
  }

  function getIcon(type) {
    switch (type) {
      case 'download': return <Download size={16} className="text-emerald-400" />
      case 'upload': return <UploadCloud size={16} className="text-indigo-400" />
      case 'share': return <Share2 size={16} className="text-purple-400" />
      case 'broadcast': return <Sparkles size={16} className="text-amber-400" />
      default: return <Info size={16} className="text-sky-400" />
    }
  }

  function formatTimeAgo(dateString) {
    if (!dateString) return 'Just now'
    const diffSec = Math.floor((Date.now() - new Date(dateString).getTime()) / 1000)
    if (diffSec < 45) return 'Just now'
    if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`
    if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`
    return `${Math.floor(diffSec / 86400)}d ago`
  }

  const unreadCount = notifications.filter(n => !n.is_read).length
  const visible = filter === 'unread' ? notifications.filter(n => !n.is_read) : notifications

  if (loading) {
    return (
      <div className="flex justify-center py-12">
        <div className="w-8 h-8 border-4 border-primary border-t-transparent rounded-full animate-spin" />
      </div>
    )
  }

  return (
    <div className="space-y-5 max-w-4xl">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-foreground font-['Space_Grotesk'] flex items-center gap-2.5">
            Notifications
            {unreadCount > 0 && (
              <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-primary/15 text-primary border border-primary/25">
                {unreadCount} unread
              </span>
            )}
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            Stay updated on file downloads, uploads, and system announcements.
          </p>
        </div>

        <div className="flex items-center gap-2">
          {unreadCount > 0 && (
            <button
              onClick={markAllRead}
              className="btn-secondary text-xs sm:text-sm flex items-center gap-1.5"
            >
              <CheckCheck size={15} /> Mark all read
            </button>
          )}
          {notifications.length > 0 && (
            <button
              onClick={clearAll}
              className="px-3 py-2 rounded-xl text-xs sm:text-sm font-medium bg-red-500/10 text-red-400 border border-red-500/20 hover:bg-red-500/20 transition-colors flex items-center gap-1.5"
            >
              <Trash2 size={15} /> Clear all
            </button>
          )}
        </div>
      </div>

      {/* Filter Pills */}
      <div className="flex items-center gap-1.5 p-1 bg-muted/60 border border-border rounded-xl w-fit">
        {[
          { id: 'all', label: `All (${notifications.length})` },
          { id: 'unread', label: `Unread (${unreadCount})` },
        ].map(tab => (
          <button
            key={tab.id}
            onClick={() => setFilter(tab.id)}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all ${
              filter === tab.id
                ? 'bg-card text-foreground shadow-sm border border-border'
                : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {visible.length === 0 ? (
        <div className="bg-card border border-border rounded-2xl p-12 text-center">
          <Bell size={40} className="mx-auto text-muted-foreground/50 mb-3" />
          <p className="text-sm font-medium text-foreground">
            {filter === 'unread' ? 'No unread notifications' : 'No notifications yet'}
          </p>
          <p className="text-xs text-muted-foreground mt-1">
            {filter === 'unread'
              ? 'You are all caught up!'
              : 'Activity alerts and announcements will appear here.'}
          </p>
        </div>
      ) : (
        <div className="bg-card border border-border rounded-2xl divide-y divide-border overflow-hidden">
          {visible.map(notif => (
            <div
              key={notif.id}
              onClick={() => markAsRead(notif)}
              className={`group p-4 flex items-start gap-3.5 transition-colors cursor-pointer ${
                !notif.is_read ? 'bg-primary/5 hover:bg-primary/10' : 'hover:bg-muted/40'
              }`}
            >
              <div className="w-9 h-9 rounded-xl bg-muted/70 border border-border flex items-center justify-center flex-shrink-0 mt-0.5">
                {getIcon(notif.type)}
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2">
                  <p className={`text-sm truncate ${!notif.is_read ? 'font-semibold text-foreground' : 'font-medium text-foreground/85'}`}>
                    {notif.title}
                  </p>
                  {!notif.is_read && (
                    <span className="w-2 h-2 rounded-full bg-primary flex-shrink-0" />
                  )}
                </div>
                {notif.message && (
                  <p className="text-xs text-muted-foreground mt-0.5 leading-relaxed">
                    {notif.message}
                  </p>
                )}
                <p className="text-[11px] text-muted-foreground/75 mt-1.5">
                  {formatTimeAgo(notif.created_at)}
                </p>
              </div>
              <button
                onClick={(e) => deleteOne(e, notif.id)}
                className="opacity-70 sm:opacity-0 group-hover:opacity-100 p-1.5 rounded-lg text-muted-foreground hover:text-red-400 hover:bg-red-500/10 transition-all flex-shrink-0"
                title="Delete notification"
              >
                <X size={15} />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
