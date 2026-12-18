import { useState, useEffect } from 'react'
import { Link } from 'react-router-dom'
import { supabase } from '../services/supabase'
import toast from 'react-hot-toast'
import { generateDirectDownloadUrl } from '../utils/helpers'
import ThemeToggle from '../components/ThemeToggle'
import { 
  Cloud, Shield, Link2, ArrowRight, AlertTriangle, 
  LogIn, UserCheck, HardDrive, Share2, Layers, CheckCircle2,
  User, Phone, Mail, FileText, Activity, Database, Copy, Plus, Folder,
  Smartphone, Zap, Lock, Globe, Star, TrendingUp, Menu, X, Bell
} from 'lucide-react'

const COUNTRIES = [
  { code: '+91', name: 'India', length: 10, flag: '🇮🇳', placeholder: '98765 43210' },
  { code: '+1', name: 'USA / Canada', length: 10, flag: '🇺🇸', placeholder: '201 555 0123' },
  { code: '+44', name: 'United Kingdom', length: 10, flag: '🇬🇧', placeholder: '7911 123456' },
  { code: '+61', name: 'Australia', length: 9, flag: '🇦🇺', placeholder: '412 345 678' },
  { code: '+880', name: 'Bangladesh', length: 10, flag: '🇧🇩', placeholder: '1712 345678' },
  { code: '+92', name: 'Pakistan', length: 10, flag: '🇵🇰', placeholder: '300 1234567' },
  { code: '+977', name: 'Nepal', length: 10, flag: '🇳🇵', placeholder: '985 1012345' },
  { code: '+65', name: 'Singapore', length: 8, flag: '🇸🇬', placeholder: '8123 4567' },
  { code: '+971', name: 'UAE', length: 9, flag: '🇦🇪', placeholder: '50 123 4567' },
  { code: '+966', name: 'Saudi Arabia', length: 9, flag: '🇸🇦', placeholder: '50 123 4567' },
  { code: '+60', name: 'Malaysia', length: 9, flag: '🇲🇾', placeholder: '12 345 6789' },
]

export default function LandingPage() {
  const [mobileNavOpen, setMobileNavOpen] = useState(false)
  const [formData, setFormData] = useState({ name: '', email: '' })
  const [selectedCountry, setSelectedCountry] = useState(COUNTRIES[0])
  const [customCode, setCustomCode] = useState('')
  const [localPhone, setLocalPhone] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [step, setStep] = useState('form') // 'form' or 'otp'
  const [otp, setOtp] = useState('')
  const [verifying, setVerifying] = useState(false)
  const [resending, setResending] = useState(false)
  const [blockMessage, setBlockMessage] = useState('')
  const [cooldownTimer, setCooldownTimer] = useState(0)
  const [resendCount, setResendCount] = useState(0)

  useEffect(() => {
    let interval = null
    if (cooldownTimer > 0) {
      interval = setInterval(() => {
        setCooldownTimer((prev) => {
          if (prev <= 1) {
            setResendCount(0)
            return 0
          }
          return prev - 1
        })
      }, 1000)
    }
    return () => {
      if (interval) clearInterval(interval)
    }
  }, [cooldownTimer])

  // Compute final full phone number
  const finalPhone = selectedCountry.code === 'other'
    ? `${customCode}${localPhone}`
    : `${selectedCountry.code}${localPhone}`

  function handleCountryChange(e) {
    const code = e.target.value
    if (code === 'other') {
      setSelectedCountry({ code: 'other', name: 'Other', length: 15, flag: '🌐', placeholder: 'Enter number with custom code' })
      setCustomCode('+')
    } else {
      const match = COUNTRIES.find(c => c.code === code)
      if (match) {
        setSelectedCountry(match)
      }
    }
    setLocalPhone('')
  }

  function handlePhoneChange(e) {
    const val = e.target.value.replace(/[^0-9]/g, '')
    const maxLength = selectedCountry.length
    if (val.length <= maxLength) {
      setLocalPhone(val)
    }
  }

  async function handleSubmit(e) {
    e.preventDefault()
    if (!formData.name || !localPhone || !formData.email) {
      toast.error('All fields are required')
      return
    }

    if (selectedCountry.code !== 'other') {
      if (localPhone.length !== selectedCountry.length) {
        toast.error(`Please enter a valid ${selectedCountry.length}-digit phone number for ${selectedCountry.name}.`)
        return
      }
    } else {
      if (!customCode.startsWith('+') || customCode.length < 2) {
        toast.error('Please enter a valid custom country code starting with + (e.g. +33).')
        return
      }
      if (localPhone.length < 7 || localPhone.length > 15) {
        toast.error('Please enter a valid phone number (between 7 and 15 digits).')
        return
      }
    }

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
    if (!emailRegex.test(formData.email)) {
      toast.error('Please enter a valid email address')
      return
    }

    setSubmitting(true)
    setBlockMessage('')
    try {
      const response = await fetch(
        `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/mail-service/send-otp`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            ...formData,
            phone: finalPhone
          })
        }
      )

      const result = await response.json()
      if (!response.ok) {
        if (response.status === 429) {
          setBlockMessage(result.error)
        }
        throw new Error(result.error || 'Failed to send verification code')
      }

      toast.success('Verification code sent to your email!')
      setStep('otp')
    } catch (err) {
      console.error(err)
      toast.error(err.message || 'Registration failed. Please try again.')
    } finally {
      setSubmitting(false)
    }
  }

  async function handleVerifyOtp(e) {
    e.preventDefault()
    if (!otp || otp.length !== 6) {
      toast.error('Please enter a valid 6-digit code')
      return
    }

    setVerifying(true)
    try {
      const response = await fetch(
        `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/mail-service/verify-otp`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            ...formData,
            phone: finalPhone,
            otp: otp
          })
        }
      )

      const result = await response.json()
      if (!response.ok) {
        throw new Error(result.error || 'Verification failed')
      }

      toast.success('Email verified and request submitted successfully!')
      setFormData({ name: '', email: '' })
      setLocalPhone('')
      setCustomCode('')
      setSelectedCountry(COUNTRIES[0])
      setOtp('')
      setStep('form')
    } catch (err) {
      console.error(err)
      toast.error(err.message || 'OTP verification failed')
    } finally {
      setVerifying(false)
    }
  }

  async function handleResendOtp() {
    if (cooldownTimer > 0) return
    setResending(true)
    setBlockMessage('')
    try {
      const response = await fetch(
        `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/mail-service/send-otp`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            ...formData,
            phone: finalPhone
          })
        }
      )

      const result = await response.json()
      if (!response.ok) {
        if (response.status === 429) {
          const remainingSec = result.remaining_seconds || 35
          setCooldownTimer(remainingSec)
          setBlockMessage(result.error)
        }
        throw new Error(result.error || 'Failed to resend verification code')
      }

      toast.success('New verification code sent!')
      setOtp('')
      const nextCount = resendCount + 1
      setResendCount(nextCount)

      if (nextCount >= 2) {
        setCooldownTimer(35)
      }
    } catch (err) {
      console.error(err)
      toast.error(err.message || 'Failed to resend OTP')
    } finally {
      setResending(false)
    }
  }

  return (
    <div className="min-h-screen w-full bg-background text-foreground font-['Plus_Jakarta_Sans'] relative overflow-hidden selection:bg-primary/30 selection:text-foreground">
      {/* Import Premium Fonts */}
      <link href="https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;500;600;700;800&family=Space+Grotesk:wght@500;600;700&display=swap" rel="stylesheet" />

      {/* Background Mesh */}
      <div className="absolute inset-0 overflow-hidden pointer-events-none z-0">
        <div className="absolute top-[-15%] left-[-10%] w-[55%] h-[55%] rounded-full bg-indigo-600/8 blur-[140px] animate-float opacity-90" />
        <div className="absolute bottom-[-5%] right-[-5%] w-[50%] h-[500px] rounded-full bg-purple-700/8 blur-[160px] animate-float-delayed opacity-80" />
        <div className="absolute top-[40%] left-[35%] w-[350px] h-[350px] rounded-full bg-cyan-500/4 blur-[110px] animate-float opacity-50" />
        <div className="absolute top-[20%] right-[15%] w-[200px] h-[200px] rounded-full bg-pink-500/5 blur-[80px]" />
        {/* Grid */}
        <div className="absolute inset-0 bg-[linear-gradient(to_right,#ffffff02_1px,transparent_1px),linear-gradient(to_bottom,#ffffff02_1px,transparent_1px)] bg-[size:32px_32px]" />
        {/* Radial vignette */}
        <div className="absolute inset-0 dark:bg-[radial-gradient(ellipse_80%_60%_at_50%_0%,transparent_60%,#030712_100%)]" />
      </div>

      {/* ─── FLOATING PILL HEADER ────────────────────────── */}
      <header className="fixed top-3 sm:top-4 left-3 sm:left-6 right-3 sm:right-6 z-50">
        <div className="max-w-6xl mx-auto rounded-2xl border border-border/90 bg-card/90 backdrop-blur-xl shadow-lg shadow-black/5 dark:shadow-black/30 px-4 sm:px-5 h-14 flex items-center justify-between gap-4">
          {/* Left: Brand + Pill Badge */}
          <a href="#" className="flex items-center gap-2.5 group shrink-0">
            <img src="/favicon.png" alt="Neo Files Logo" className="w-8 h-8 object-contain group-hover:rotate-12 transition-transform duration-500" />
            <span className="font-bold text-lg tracking-tight text-foreground font-['Space_Grotesk']">
              Neo<span className="text-primary">Files</span>
            </span>
            <span className="hidden sm:inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-primary/10 text-primary border border-primary/20">
              B2 + R2
            </span>
          </a>

          {/* Center: Clean Inline Links */}
          <nav className="hidden md:flex items-center gap-6 text-[13px] font-medium text-muted-foreground">
            {[
              { href: '#features', label: 'Features' },
              { href: '#how-it-works', label: 'How It Works' },
              { href: '#security', label: 'Security' },
            ].map((item) => (
              <a
                key={item.href}
                href={item.href}
                className="hover:text-foreground transition-colors duration-200"
              >
                {item.label}
              </a>
            ))}
            <Link
              to="/privacy"
              className="hover:text-foreground transition-colors duration-200"
            >
              Privacy
            </Link>
          </nav>

          {/* Right: Theme + Sign In + Get Started */}
          <div className="flex items-center gap-2">
            <ThemeToggle />
            <Link
              to="/login"
              className="hidden sm:inline-flex items-center px-3.5 py-1.5 rounded-xl border border-border bg-background hover:bg-muted text-foreground text-xs font-semibold transition-all duration-200"
            >
              Sign In
            </Link>
            <Link
              to="/login"
              className="hidden sm:inline-flex items-center gap-1.5 px-4 py-1.5 bg-primary hover:bg-primary/90 text-primary-foreground rounded-xl text-xs font-semibold shadow-sm shadow-primary/25 transition-all duration-200"
            >
              Get Started <ArrowRight size={13} />
            </Link>
            <button
              type="button"
              onClick={() => setMobileNavOpen(o => !o)}
              className="md:hidden p-2 rounded-xl bg-muted/70 hover:bg-muted border border-border text-foreground transition-colors"
              aria-label="Toggle navigation menu"
            >
              {mobileNavOpen ? <X size={18} /> : <Menu size={18} />}
            </button>
          </div>
        </div>

        {/* Mobile Dropdown Menu */}
        {mobileNavOpen && (
          <div className="md:hidden max-w-6xl mx-auto mt-2 rounded-2xl border border-border bg-card/95 backdrop-blur-xl px-4 py-4 space-y-2 shadow-xl animate-fade-in">
            {[
              { href: '#features', label: 'Features' },
              { href: '#how-it-works', label: 'How It Works' },
              { href: '#security', label: 'Security' },
            ].map((item) => (
              <a
                key={item.href}
                href={item.href}
                onClick={() => setMobileNavOpen(false)}
                className="block px-3.5 py-2.5 rounded-xl text-sm font-medium text-foreground hover:bg-muted transition-colors"
              >
                {item.label}
              </a>
            ))}
            <Link
              to="/privacy"
              onClick={() => setMobileNavOpen(false)}
              className="block px-3.5 py-2.5 rounded-xl text-sm font-medium text-foreground hover:bg-muted transition-colors"
            >
              Privacy Policy
            </Link>
            <Link
              to="/login"
              onClick={() => setMobileNavOpen(false)}
              className="w-full mt-2 inline-flex items-center justify-center gap-2 px-4 py-3 bg-primary hover:bg-primary/90 text-primary-foreground rounded-xl text-sm font-semibold shadow-sm"
            >
              <LogIn size={15} />
              Sign Up / Sign In
            </Link>
          </div>
        )}
      </header>

      {/* ─── HERO SECTION ────────────────────────────────── */}
      <section className="relative z-10 max-w-6xl mx-auto px-4 sm:px-6 pt-28 pb-20 lg:pt-36 lg:pb-24 w-full">
        <div className="grid lg:grid-cols-12 gap-12 lg:gap-10 items-center">

          {/* Left: Content */}
          <div className="lg:col-span-6 space-y-7 text-center lg:text-left">

            {/* Live Badge */}
            <div className="inline-flex items-center gap-2 px-3.5 py-1.5 bg-primary/10 border border-primary/25 text-primary rounded-full text-[11px] font-semibold uppercase tracking-wider animate-fade-in-up">
              <span className="relative flex h-2 w-2">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-primary opacity-75" />
                <span className="relative inline-flex rounded-full h-2 w-2 bg-primary" />
              </span>
              Zero-Egress Cloud Distribution • B2 &amp; R2
            </div>

            {/* Headline */}
            <div className="animate-fade-in-up animation-delay-100">
              <h1 className="text-4xl sm:text-5xl lg:text-[3.35rem] font-extrabold text-foreground tracking-tight leading-[1.08] font-['Space_Grotesk']">
                Distribute builds on{' '}
                <span className="bg-clip-text text-transparent bg-gradient-to-r from-indigo-500 via-purple-500 to-pink-500">
                  B2 &amp; Cloudflare R2.
                </span>
                <br />
                At full Edge speed.
              </h1>
              <p className="mt-5 text-base sm:text-lg text-muted-foreground max-w-lg mx-auto lg:mx-0 leading-relaxed">
                Connect your own <span className="text-foreground font-semibold">Backblaze B2</span> or <span className="text-foreground font-semibold">Cloudflare R2</span> bucket (10 GB free) and get branded download pages, PIN &amp; expiry links, APK Version APIs, and instant Discord/Telegram download alerts.
              </p>
            </div>

            {/* Android Download Button */}
            <div className="animate-fade-in-up animation-delay-300 max-w-lg mx-auto lg:mx-0">
              <a
                href="https://neofilestransfer.site/download/137c0037e239"
                rel="noopener noreferrer"
                className="relative flex items-center justify-between gap-4 w-full px-5 py-4 bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white rounded-2xl font-semibold overflow-hidden shadow-lg shadow-emerald-600/20 transition-all duration-300 hover:-translate-y-0.5"
              >
                <span className="absolute -left-2 -top-2 w-14 h-14 rounded-full bg-emerald-400/20 animate-ping" />
                <span className="animate-btn-shine absolute top-0 left-0 w-16 h-full bg-gradient-to-r from-transparent via-white/25 to-transparent pointer-events-none z-20" />

                <div className="flex items-center gap-3 relative z-10">
                  <div className="w-12 h-12 bg-white/15 border border-white/20 rounded-xl flex items-center justify-center flex-shrink-0">
                    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="#3DDC84" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" className="w-7 h-7">
                      <line x1="8.5" y1="4.5" x2="6" y2="2" />
                      <line x1="15.5" y1="4.5" x2="18" y2="2" />
                      <path d="M5 11a7 7 0 0 1 14 0v4a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2z" />
                      <circle cx="9.5" cy="11" r="0.8" fill="#3DDC84" stroke="none" />
                      <circle cx="14.5" cy="11" r="0.8" fill="#3DDC84" stroke="none" />
                    </svg>
                  </div>
                  <div className="text-left">
                    <p className="text-[10px] text-emerald-100 font-medium uppercase tracking-widest leading-none mb-1">Download for</p>
                    <p className="text-base font-bold font-['Space_Grotesk'] leading-none">Android App</p>
                  </div>
                </div>

                <div className="relative z-10 flex items-center gap-2">
                  <span className="px-2.5 py-1 bg-white/15 border border-white/20 rounded-lg text-[10px] font-bold text-emerald-50 uppercase tracking-wider">Free APK</span>
                  <ArrowRight size={16} className="text-emerald-100" />
                </div>
              </a>
            </div>

            {/* Stats row */}
            <div className="flex flex-wrap gap-6 justify-center lg:justify-start animate-fade-in-up animation-delay-300 pt-1">
              {[
                { val: '10 GB Free', label: 'Your Own B2 or R2 Bucket', color: 'text-emerald-500' },
                { val: '$0 Egress', label: 'Cloudflare Edge Streaming', color: 'text-indigo-500' },
                { val: 'Instant', label: 'Google Sign Up & Sync', color: 'text-purple-500' },
              ].map((s, i) => (
                <div key={i} className="text-center lg:text-left">
                  <p className={`text-lg font-black font-['Space_Grotesk'] ${s.color}`}>{s.val}</p>
                  <p className="text-[11px] text-muted-foreground font-medium leading-tight">{s.label}</p>
                </div>
              ))}
            </div>
          </div>

          {/* Right: Instant Console Card */}
          <div id="register" className="lg:col-span-6 relative flex justify-center lg:justify-end animate-fade-in-up animation-delay-300">
            <div className="relative w-full max-w-md">
              <div className="absolute -inset-4 bg-gradient-to-tr from-indigo-500/20 via-purple-500/15 to-pink-500/10 rounded-3xl filter blur-2xl opacity-90 pointer-events-none" />

              <div className="relative bg-card/95 backdrop-blur-3xl border border-border shadow-2xl p-6 sm:p-8 rounded-3xl space-y-6 z-10 w-full">
                <div className="flex items-center gap-3.5">
                  <div className="w-11 h-11 bg-primary/10 border border-primary/20 rounded-2xl flex items-center justify-center">
                    <UserCheck size={22} className="text-primary" />
                  </div>
                  <div>
                    <h3 className="text-xl font-bold text-foreground font-['Space_Grotesk']">Instant Console Access</h3>
                    <p className="text-xs text-muted-foreground">Sign up &amp; start in seconds — zero waiting</p>
                  </div>
                </div>

                <div className="space-y-2.5 text-xs text-foreground/90">
                  <div className="flex items-center gap-3 p-3 rounded-xl bg-muted/60 border border-border transition-colors hover:bg-muted">
                    <CheckCircle2 size={16} className="text-emerald-500 shrink-0" />
                    <span>Bring your own <strong>Backblaze B2</strong> or <strong>Cloudflare R2</strong> &amp; migrate anytime</span>
                  </div>
                  <div className="flex items-center gap-3 p-3 rounded-xl bg-muted/60 border border-border transition-colors hover:bg-muted">
                    <CheckCircle2 size={16} className="text-emerald-500 shrink-0" />
                    <span>PIN-locked links, expiry limits, Release Notes &amp; APK Version API</span>
                  </div>
                  <div className="flex items-center gap-3 p-3 rounded-xl bg-muted/60 border border-border transition-colors hover:bg-muted">
                    <CheckCircle2 size={16} className="text-emerald-500 shrink-0" />
                    <span>Synced Web + Android apps with multi-device session control</span>
                  </div>
                </div>

                <Link
                  to="/login"
                  className="w-full inline-flex items-center justify-center gap-2.5 py-3.5 px-5 rounded-xl bg-gradient-to-r from-indigo-600 to-purple-600 hover:from-indigo-500 hover:to-purple-500 text-white font-semibold text-sm shadow-lg shadow-indigo-500/25 transition-all duration-200 hover:-translate-y-0.5"
                >
                  <LogIn size={17} />
                  Sign Up / Sign In with Google
                  <ArrowRight size={16} />
                </Link>
              </div>
            </div>
          </div>

        </div>
      </section>

      {/* ─── HOW IT WORKS SECTION ────────────────────────── */}
      <section id="how-it-works" className="relative z-10 py-20 sm:py-24 border-y border-border/70">
        <div className="absolute inset-0 bg-gradient-to-b from-muted/30 to-transparent pointer-events-none" />
        <div className="relative max-w-6xl mx-auto px-4 sm:px-6">

          <div className="text-center max-w-2xl mx-auto mb-14 space-y-3 animate-fade-in-up">
            <div className="inline-flex items-center gap-2 px-3 py-1 bg-indigo-500/10 border border-indigo-500/20 text-indigo-500 rounded-full text-xs font-semibold uppercase tracking-widest mb-1">
              <Zap size={12} className="fill-indigo-500" />
              3-Step Workflow
            </div>
            <h2 className="text-3xl sm:text-4xl font-extrabold text-foreground font-['Space_Grotesk'] leading-tight">
              From Bucket to Share Link in Seconds
            </h2>
            <p className="text-sm sm:text-base text-muted-foreground max-w-lg mx-auto leading-relaxed">
              Connect your own S3-compatible storage, upload with version tracking, and share anywhere.
            </p>
          </div>

          <div className="grid md:grid-cols-3 gap-6 relative">
            <div className="hidden md:block absolute top-12 left-[33%] right-[33%] h-px bg-gradient-to-r from-indigo-500/40 via-purple-500/40 to-pink-500/40 z-0" />

            {[
              {
                step: '01',
                icon: <HardDrive size={26} />,
                title: 'Connect B2 or R2 Storage',
                desc: 'Link your own Backblaze B2 (no card) or Cloudflare R2 (zero egress) bucket. Migrate between B2 & R2 anytime with one click.',
                color: 'from-indigo-500 to-cyan-500',
                iconBg: 'bg-indigo-500/10 border-indigo-500/25 text-indigo-500',
                glow: 'hover:border-indigo-500/40',
              },
              {
                step: '02',
                icon: <Link2 size={26} />,
                title: 'Upload & Brand Your Links',
                desc: 'Drag & drop, Ctrl+V paste screenshots, tag files, and add App Name + collapsible Release Notes with PIN or expiry protection.',
                color: 'from-purple-500 to-pink-500',
                iconBg: 'bg-purple-500/10 border-purple-500/25 text-purple-500',
                glow: 'hover:border-purple-500/40',
              },
              {
                step: '03',
                icon: <Bell size={26} />,
                title: 'Edge Delivery & Live Alerts',
                desc: 'Stream at full Cloudflare Edge speed with instant Discord or Telegram webhook notifications on every download.',
                color: 'from-pink-500 to-amber-500',
                iconBg: 'bg-pink-500/10 border-pink-500/25 text-pink-500',
                glow: 'hover:border-pink-500/40',
              },
            ].map((item, i) => (
              <div
                key={i}
                className={`relative z-10 bg-card/90 backdrop-blur-xl border border-border rounded-2xl p-7 space-y-5 hover:bg-muted/50 transition-all duration-300 hover:-translate-y-1.5 group overflow-hidden shadow-sm ${item.glow}`}
              >
                <div className={`absolute top-0 left-0 w-full h-[2px] bg-gradient-to-r ${item.color} opacity-0 group-hover:opacity-100 transition-opacity duration-300`} />

                <div className="flex items-center gap-3">
                  <span className={`text-xs font-black font-mono tracking-widest bg-gradient-to-r ${item.color} bg-clip-text text-transparent`}>{item.step}</span>
                  <div className="flex-1 h-px bg-border" />
                </div>

                <div className={`w-13 h-13 w-14 h-14 ${item.iconBg} border rounded-2xl flex items-center justify-center group-hover:scale-110 transition-transform duration-300`}>
                  {item.icon}
                </div>

                <div className="space-y-2">
                  <h3 className="text-lg font-bold text-foreground font-['Space_Grotesk']">{item.title}</h3>
                  <p className="text-sm text-muted-foreground leading-relaxed">{item.desc}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ─── FEATURES SECTION ────────────────────────────── */}
      <section id="features" className="relative z-10 py-24 border-b border-border/70">
        <div className="absolute inset-0 bg-gradient-to-b from-transparent via-muted/30 to-transparent pointer-events-none" />

        <div className="relative max-w-6xl mx-auto px-4 sm:px-6">
          <div className="text-center max-w-2xl mx-auto mb-14 space-y-3 animate-fade-in-up">
            <div className="inline-flex items-center gap-2 px-3 py-1 bg-purple-500/10 border border-purple-500/20 text-purple-500 rounded-full text-xs font-semibold uppercase tracking-widest mb-1">
              <Star size={12} className="fill-purple-500" />
              Everything Included
            </div>
            <h2 className="text-3xl sm:text-4xl font-extrabold text-foreground font-['Space_Grotesk'] leading-tight">
              Built for Modern File &amp; App Distribution
            </h2>
            <p className="text-sm sm:text-base text-muted-foreground max-w-lg mx-auto leading-relaxed">
              Every tool you need to host, version, protect, and track your builds across Web &amp; Android.
            </p>
          </div>

          <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-6">
            {[
              {
                num: '01',
                icon: <HardDrive size={22} />,
                title: 'Backblaze B2 & Cloudflare R2',
                desc: 'Connect your own B2 or R2 bucket (10 GB free), monitor live quota in your sidebar, and migrate buckets seamlessly.',
                gradient: 'from-indigo-500 to-cyan-400',
                glow: 'group-hover:border-indigo-500/40',
                iconBg: 'bg-indigo-500/10 border-indigo-500/20 text-indigo-500',
              },
              {
                num: '02',
                icon: <Layers size={22} />,
                title: 'Smart Versioning & Duplicate Check',
                desc: 'Re-uploading the same filename prompts to push v2 without breaking your share link or APK Version API endpoint.',
                gradient: 'from-emerald-500 to-teal-400',
                glow: 'group-hover:border-emerald-500/40',
                iconBg: 'bg-emerald-500/10 border-emerald-500/20 text-emerald-500',
              },
              {
                num: '03',
                icon: <Lock size={22} />,
                title: 'PIN, Expiry & Download Limits',
                desc: 'Create custom protected links with 4-digit PINs, expiration timers, one-time links, or max download caps.',
                gradient: 'from-purple-500 to-pink-400',
                glow: 'group-hover:border-purple-500/40',
                iconBg: 'bg-purple-500/10 border-purple-500/20 text-purple-500',
              },
              {
                num: '04',
                icon: <Folder size={22} />,
                title: 'On-Demand Folder ZIP & Grid View',
                desc: 'Browse in List or Grid view, star important files, filter by Beta/Release tags, and stream folders as instant ZIPs.',
                gradient: 'from-cyan-500 to-indigo-400',
                glow: 'group-hover:border-cyan-500/40',
                iconBg: 'bg-cyan-500/10 border-cyan-500/20 text-cyan-500',
              },
              {
                num: '05',
                icon: <Bell size={22} />,
                title: 'Discord & Telegram Alerts',
                desc: 'Get real-time webhook notifications on Discord or Telegram with device & browser details whenever a file is downloaded.',
                gradient: 'from-pink-500 to-purple-400',
                glow: 'group-hover:border-pink-500/40',
                iconBg: 'bg-pink-500/10 border-pink-500/20 text-pink-500',
              },
              {
                num: '06',
                icon: <Smartphone size={22} />,
                title: 'Web + Android App in Sync',
                desc: 'Manage uploads, Recycle Bin, notifications, and active devices across both Website and Android with zero idle logout.',
                gradient: 'from-amber-500 to-orange-400',
                glow: 'group-hover:border-amber-500/40',
                iconBg: 'bg-amber-500/10 border-amber-500/20 text-amber-500',
              },
            ].map((card, i) => (
              <div
                key={i}
                className={`relative bg-card/90 backdrop-blur-xl border border-border p-7 rounded-2xl space-y-4 hover:bg-muted/50 transition-all duration-300 group hover:-translate-y-1.5 overflow-hidden shadow-sm animate-fade-in-up ${card.glow}`}
                style={{ animationDelay: `${i * 80}ms` }}
              >
                <div className={`absolute top-0 left-0 w-full h-[2px] bg-gradient-to-r ${card.gradient} opacity-0 group-hover:opacity-100 transition-opacity duration-300`} />
                <span className="absolute top-4 right-5 text-5xl font-black text-muted-foreground/15 font-['Space_Grotesk'] select-none">{card.num}</span>

                <div className={`w-11 h-11 ${card.iconBg} border rounded-xl flex items-center justify-center group-hover:scale-110 transition-transform duration-300`}>
                  {card.icon}
                </div>
                <h3 className="font-bold text-base text-foreground font-['Space_Grotesk']">{card.title}</h3>
                <p className="text-muted-foreground text-sm leading-relaxed">{card.desc}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ─── SECURITY SECTION ────────────────────────────── */}
      <section id="security" className="relative z-10 max-w-6xl mx-auto px-4 sm:px-6 py-24">
        <div className="relative bg-card/95 border border-border rounded-3xl overflow-hidden shadow-xl animate-fade-in-up">
          <div className="absolute top-0 right-0 w-[450px] h-[350px] bg-indigo-500/10 rounded-full blur-[120px] pointer-events-none" />
          <div className="absolute bottom-0 left-0 w-[300px] h-[300px] bg-emerald-500/10 rounded-full blur-[100px] pointer-events-none" />

          <div className="relative z-10 p-8 sm:p-12">
            <div className="flex flex-col lg:flex-row gap-12 items-start lg:items-center justify-between">
              <div className="space-y-6 max-w-xl">
                <div className="inline-flex items-center gap-2 px-3 py-1 bg-emerald-500/10 border border-emerald-500/25 text-emerald-500 rounded-full text-xs font-semibold uppercase tracking-widest">
                  <Shield size={12} className="animate-pulse" />
                  Secure by design
                </div>

                <h3 className="text-3xl sm:text-4xl font-bold text-foreground font-['Space_Grotesk'] leading-tight">
                  Total control over{' '}
                  <span className="bg-clip-text text-transparent bg-gradient-to-r from-emerald-500 to-cyan-500">
                    your files &amp; sessions
                  </span>
                </h3>

                <p className="text-muted-foreground text-sm sm:text-base leading-relaxed">
                  Powered by Supabase Row-Level Security and Cloudflare Edge Workers. Your bucket keys stay protected server-side, and you can view or log out any Web or Android session remotely.
                </p>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {[
                    'Strict Row Level Security (RLS)',
                    'Google OAuth Instant Access',
                    'Multi-Device Session Control',
                    'PIN & Expiry Share Links',
                    'Encrypted TLS Streams',
                    '100% Bucket Ownership (B2 / R2)',
                  ].map((item, i) => (
                    <div key={i} className="flex items-center gap-2.5 text-sm text-foreground/90">
                      <div className="w-5 h-5 bg-emerald-500/10 border border-emerald-500/25 rounded-full flex items-center justify-center flex-shrink-0">
                        <CheckCircle2 size={12} className="text-emerald-500" />
                      </div>
                      {item}
                    </div>
                  ))}
                </div>
              </div>

              {/* Terminal-style code block */}
              <div className="w-full lg:w-auto lg:flex-shrink-0 lg:min-w-[350px] overflow-x-auto">
                <div className="bg-[#0B1120] text-slate-200 border border-border rounded-2xl overflow-hidden shadow-lg">
                  <div className="flex items-center gap-2 px-4 py-3 border-b border-white/10 bg-white/5">
                    <div className="w-3 h-3 rounded-full bg-red-500/80" />
                    <div className="w-3 h-3 rounded-full bg-amber-500/80" />
                    <div className="w-3 h-3 rounded-full bg-emerald-500/80" />
                    <span className="ml-2 text-[10px] text-slate-400 font-mono">user_sessions_rls.sql</span>
                  </div>
                  <div className="p-5 font-mono text-[11px] leading-relaxed space-y-1">
                    <p><span className="text-purple-400">CREATE POLICY</span> <span className="text-emerald-300">"own_sessions_only"</span></p>
                    <p className="pl-4"><span className="text-purple-400">ON</span> <span className="text-cyan-300">public.user_sessions</span></p>
                    <p className="pl-4"><span className="text-purple-400">FOR ALL USING</span> (</p>
                    <p className="pl-8 text-slate-200">auth.uid() <span className="text-slate-400">=</span> user_id</p>
                    <p className="pl-4">);</p>
                    <p className="text-slate-500 pt-2">-- ✓ Web + Android Realtime Sync</p>
                    <p className="text-emerald-400/90">-- ✓ Zero Idle Auto-Logout</p>
                  </div>
                </div>

                <div className="mt-5 flex justify-center lg:justify-start">
                  <Link
                    to="/login"
                    className="px-7 py-3.5 bg-primary text-primary-foreground hover:bg-primary/90 shadow-lg shadow-primary/20 rounded-xl text-sm font-bold transition-all duration-200 inline-flex items-center gap-2 transform hover:scale-[1.02] active:scale-95 w-full sm:w-auto justify-center"
                  >
                    Open NeoFiles Console
                    <ArrowRight size={15} />
                  </Link>
                </div>
              </div>
            </div>

            <div className="mt-10 pt-8 border-t border-border grid grid-cols-3 gap-6 text-center">
              {[
                { val: 'B2 + R2', label: 'Dual Cloud Storage' },
                { val: 'Zero Egress', label: 'Cloudflare Edge CDN' },
                { val: 'Strict RLS', label: 'Database Isolation' },
              ].map((s, i) => (
                <div key={i}>
                  <p className="text-xl sm:text-2xl font-black text-foreground font-['Space_Grotesk']">{s.val}</p>
                  <p className="text-xs text-muted-foreground mt-1">{s.label}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* ─── FOOTER ──────────────────────────────────────── */}
      <footer className="relative z-10 border-t border-border py-12 bg-muted/40">
        <div className="max-w-6xl mx-auto px-4 sm:px-6">
          <div className="flex flex-col sm:flex-row items-center justify-between gap-8 text-center sm:text-left">
            <div className="flex flex-col items-center sm:items-start gap-3">
              <div className="flex flex-col sm:flex-row items-center gap-2 sm:gap-3">
                <div className="flex items-center gap-2.5">
                  <img src="/favicon.png" alt="Neo Files Logo" className="w-7 h-7 object-contain" />
                  <span className="text-sm font-semibold text-foreground font-['Space_Grotesk']">
                    Neo<span className="text-primary">Files</span>
                  </span>
                </div>
                <span className="hidden sm:inline text-muted-foreground/50">•</span>
                <span className="text-xs text-muted-foreground font-medium">Powered by B2, Cloudflare R2 &amp; Supabase</span>
              </div>

              <div className="flex flex-col items-center sm:items-start gap-1">
                <p className="text-[11px] text-muted-foreground">
                  Made with ❤️ for developers
                </p>
                <p className="text-[11px] text-muted-foreground">
                  Support:{' '}
                  <a href="mailto:rupambairagya08@gmail.com" className="text-primary hover:underline font-mono transition-colors">
                    rupambairagya08@gmail.com
                  </a>
                </p>
              </div>
            </div>

            <div className="flex gap-6 text-xs text-muted-foreground font-medium">
              <Link to="/privacy" className="hover:text-foreground transition-colors">Privacy Policy</Link>
              <Link to="/terms" className="hover:text-foreground transition-colors">Terms of Service</Link>
            </div>

          </div>
        </div>
      </footer>
    </div>
  )
}
