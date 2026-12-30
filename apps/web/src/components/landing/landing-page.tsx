'use client';

import { useEffect, useRef, useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import {
  ArrowRight,
  ArrowUpRight,
  BarChart3,
  Gift,
  Layers,
  Mail,
  Menu,
  MessageSquare,
  MonitorSmartphone,
  ShieldCheck,
  ShoppingBag,
  Smartphone,
  Sparkles,
  Star,
  Users,
  X,
  Zap,
} from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';

const marquee = [
  'Any POS',
  'E-commerce',
  'Custom APIs',
  'Points & redemption',
  'Gold · Platinum tiers',
  'WhatsApp + Email',
  'Survey after every sale',
  'OTP at checkout',
  'Customer 360',
];

const connectors = [
  { title: 'POS systems', body: 'Counter sales, enrolments and redemptions from the till you already use.' },
  { title: 'Online stores', body: 'Web and app checkouts post to the same member, points and history.' },
  { title: 'Custom systems', body: 'Connect any platform through APIs and keep one loyalty record.' },
  { title: 'Messaging', body: 'WhatsApp, email and surveys stay attached to that same customer.' },
];

const features = [
  {
    icon: Layers,
    title: 'Tiers that feel earned',
    body: 'Classic to Platinum, driven by real spend. Shoppers see status; staff see it at the counter.',
    accent: 'from-[#B9EB32]/20 to-transparent',
  },
  {
    icon: Gift,
    title: 'Redeem with OTP',
    body: 'Points convert at checkout. A one-time code keeps redemptions locked to the right customer.',
    accent: 'from-[#88C8FF]/20 to-transparent',
  },
  {
    icon: Users,
    title: 'Segments that act',
    body: 'Group by spend, recency, visits and discount behaviour — then export or target the list.',
    accent: 'from-[#B9EB32]/20 to-transparent',
  },
  {
    icon: BarChart3,
    title: 'Discount intelligence',
    body: 'Find heaviest and lightest discount users by value and percent, across any date range.',
    accent: 'from-[#88C8FF]/20 to-transparent',
  },
  {
    icon: MessageSquare,
    title: 'Feedback on the receipt',
    body: 'Every completed sale can carry a survey link. Answers land on the same customer record.',
    accent: 'from-[#B9EB32]/20 to-transparent',
  },
  {
    icon: Mail,
    title: 'WhatsApp, then email',
    body: 'Welcome, transaction and OTP messages go to WhatsApp first, with email when a customer has one.',
    accent: 'from-[#88C8FF]/20 to-transparent',
  },
];

const tiers = [
  { name: 'Classic', pts: 'Up to 50,001', tone: 'bg-white/5 text-white/80' },
  { name: 'Silver', pts: '50,002 – 1,00,002', tone: 'bg-white/10 text-white' },
  { name: 'Gold', pts: '1,00,003 – 2,50,003', tone: 'bg-[#B9EB32] text-[#000820]' },
  { name: 'Platinum', pts: '2,50,004+', tone: 'bg-[#88C8FF] text-[#000820]' },
];

function CountUp({ end, suffix = '' }: { end: number; suffix?: string }) {
  const [n, setN] = useState(0);
  useEffect(() => {
    let frame = 0;
    const start = performance.now();
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / 1100);
      setN(Math.round(end * (1 - Math.pow(1 - t, 3))));
      if (t < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    const fallback = window.setTimeout(() => setN(end), 1300);
    return () => {
      cancelAnimationFrame(frame);
      window.clearTimeout(fallback);
    };
  }, [end]);
  return (
    <>
      {n.toLocaleString()}
      {suffix}
    </>
  );
}

export function LandingPage() {
  const { user } = useAuth();
  const [menuOpen, setMenuOpen] = useState(false);
  const [overHero, setOverHero] = useState(true);
  const heroRef = useRef<HTMLElement | null>(null);
  const primaryHref = user ? (user.role === 'platform_admin' ? '/admin/clients' : '/dashboard') : '/login';
  const primaryLabel = user ? 'Open dashboard' : 'Login';

  useEffect(() => {
    const hero = heroRef.current;
    if (!hero) return;
    const observer = new IntersectionObserver(
      ([entry]) => setOverHero(entry.isIntersecting),
      { rootMargin: '-76px 0px 0px 0px', threshold: 0.08 },
    );
    observer.observe(hero);
    return () => observer.disconnect();
  }, []);

  return (
    <div className="min-h-screen bg-[#F4F1EA] text-[#000820]">
      <header
        className={`sticky top-0 z-50 ${
          overHero
            ? 'bg-[#000820]/40 backdrop-blur-md'
            : 'border-b border-[#E7E1D6] bg-[#F4F1EA]/95 backdrop-blur-xl'
        }`}
      >
        <div className="mx-auto flex h-[76px] max-w-6xl items-center justify-between px-5 sm:px-8">
          <Link href="/" className="flex items-center" aria-label="Loyalty Plus home">
            <Image
              src={overHero ? '/brand/logo-white.png' : '/brand/logo-navy.png'}
              alt="Loyalty Plus"
              width={168}
              height={36}
              className="h-8 w-auto object-contain"
              priority
            />
          </Link>

          <nav className={`hidden items-center gap-8 text-sm font-semibold md:flex ${overHero ? 'text-white/70' : 'text-[#3D4F63]'}`}>
            <a href="#channels" className={overHero ? 'hover:text-white' : 'hover:text-[#000820]'}>Channels</a>
            <a href="#features" className={overHero ? 'hover:text-white' : 'hover:text-[#000820]'}>Features</a>
            <a href="#how-it-works" className={overHero ? 'hover:text-white' : 'hover:text-[#000820]'}>How it works</a>
          </nav>

          <div className="flex items-center gap-2">
            <Link
              href={primaryHref}
              className="inline-flex h-10 items-center rounded-full bg-[#B9EB32] px-4 text-sm font-black text-[#000820] shadow-[0_0_24px_rgba(185,235,50,0.35)] transition hover:bg-[#c8f24d] sm:px-5"
            >
              {primaryLabel}
            </Link>
            <button
              type="button"
              className={`inline-flex h-10 w-10 items-center justify-center rounded-full border md:hidden ${
                overHero ? 'border-white/20 text-white' : 'border-[#D9D2C5] text-[#000820]'
              }`}
              onClick={() => setMenuOpen((v) => !v)}
              aria-label={menuOpen ? 'Close menu' : 'Open menu'}
            >
              {menuOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
            </button>
          </div>
        </div>
        {menuOpen && (
          <div className="border-t border-white/10 bg-[#000820] px-5 py-4 md:hidden">
            <div className="flex flex-col gap-3 text-sm font-semibold text-white">
              <a href="#channels" onClick={() => setMenuOpen(false)}>Channels</a>
              <a href="#features" onClick={() => setMenuOpen(false)}>Features</a>
              <a href="#how-it-works" onClick={() => setMenuOpen(false)}>How it works</a>
              <Link href={primaryHref} className="mt-1 inline-flex h-10 items-center justify-center rounded-full bg-[#B9EB32] font-black text-[#000820]">
                {primaryLabel}
              </Link>
            </div>
          </div>
        )}
      </header>

      {/* Hero */}
      <section ref={heroRef} className="relative -mt-[76px] overflow-hidden bg-[#000820] pt-[76px] text-white">
        <div className="pointer-events-none absolute inset-0 lp-grid opacity-70" />
        <div className="pointer-events-none absolute inset-0 lp-noise opacity-40" />
        <div className="pointer-events-none absolute -left-24 top-24 h-[420px] w-[420px] rounded-full bg-[#B9EB32]/20 blur-[110px]" />
        <div className="pointer-events-none absolute right-0 top-10 h-[380px] w-[380px] rounded-full bg-[#88C8FF]/20 blur-[120px]" />
        <div className="pointer-events-none absolute bottom-0 left-1/3 h-[220px] w-[420px] rounded-full bg-[#B9EB32]/10 blur-[90px]" />

        <div className="relative mx-auto grid max-w-6xl items-center gap-14 px-5 pb-20 pt-14 sm:px-8 lg:grid-cols-[1.05fr_0.95fr] lg:pb-28 lg:pt-20">
          <div>
            <div className="mb-6 inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/5 px-3 py-1.5 text-[11px] font-bold uppercase tracking-[0.2em] text-[#B9EB32]">
              <Sparkles className="h-3.5 w-3.5" />
              Loyalty for every sales system
            </div>
            <h1 className="text-[36px] font-black leading-[1.02] tracking-tight sm:text-[52px] lg:text-[64px]">
              Turn shoppers into
              <span className="mt-1 block italic font-semibold text-[#B9EB32]" style={{ fontFamily: 'Fraunces, Georgia, serif' }}>
                regulars.
              </span>
            </h1>
            <p className="mt-6 max-w-lg text-[17px] leading-relaxed text-white/70">
              One loyalty platform for every system you sell through. Enrol with OTP, earn on every purchase,
              redeem at checkout, and keep WhatsApp, email and surveys on the same customer.
            </p>
            <div className="mt-8 flex flex-wrap items-center gap-3">
              <Link
                href={primaryHref}
                className="inline-flex h-12 items-center gap-2 rounded-full bg-[#B9EB32] px-6 text-sm font-black text-[#000820] shadow-[0_12px_40px_rgba(185,235,50,0.35)] transition hover:translate-y-[-1px] hover:bg-[#c8f24d]"
              >
                {user ? 'Go to dashboard' : 'Login to dashboard'}
                <ArrowRight className="h-4 w-4" />
              </Link>
              <a
                href="#features"
                className="inline-flex h-12 items-center gap-2 rounded-full border border-white/15 bg-white/5 px-6 text-sm font-bold text-white backdrop-blur hover:border-[#B9EB32]/50"
              >
                Explore the product
                <ArrowUpRight className="h-4 w-4" />
              </a>
            </div>
            <div className="mt-10 grid max-w-lg grid-cols-3 gap-3 border-t border-white/10 pt-6 sm:gap-4">
              <div>
                <p className="text-2xl font-black text-[#B9EB32]"><CountUp end={4} /></p>
                <p className="mt-1 text-[10px] font-semibold uppercase tracking-wider text-white/50 sm:text-[11px]">Loyalty tiers</p>
              </div>
              <div>
                <p className="text-2xl font-black text-white">All</p>
                <p className="mt-1 text-[10px] font-semibold uppercase tracking-wider text-white/50 sm:text-[11px]">Sales systems</p>
              </div>
              <div>
                <p className="text-2xl font-black text-[#88C8FF]">OTP</p>
                <p className="mt-1 text-[10px] font-semibold uppercase tracking-wider text-white/50 sm:text-[11px]">Secure redeem</p>
              </div>
            </div>
          </div>

          <div className="relative mx-auto w-full max-w-[520px] xl:h-[520px]">
            <div className="absolute right-6 top-8 hidden h-28 w-28 rounded-full border border-[#B9EB32]/30 xl:block">
              <span className="absolute inset-0 rounded-full border border-[#B9EB32]/40" style={{ animation: 'lp-pulse-ring 2.8s ease-out infinite' }} />
            </div>

            <div className="lp-float relative overflow-hidden rounded-[28px] border border-white/10 bg-[#07122c]/90 shadow-[0_30px_80px_rgba(0,0,0,0.45)] backdrop-blur-xl xl:absolute xl:left-0 xl:top-6 xl:w-[88%]">
              <div className="flex items-center justify-between border-b border-white/10 px-5 py-4">
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-[0.22em] text-[#B9EB32]">Sample dashboard</p>
                  <p className="mt-1 text-sm font-bold">Today across stores</p>
                </div>
                <span className="rounded-full bg-[#B9EB32]/15 px-2.5 py-1 text-[10px] font-black text-[#B9EB32]">DEMO</span>
              </div>
              <div className="grid grid-cols-3 gap-2 p-4">
                {[
                  { l: 'Members', v: '12,480' },
                  { l: 'Issued', v: '86.2k' },
                  { l: 'Redeemed', v: '19.4k' },
                ].map((s) => (
                  <div key={s.l} className="rounded-2xl bg-white/5 p-3">
                    <p className="text-[10px] uppercase tracking-wider text-white/45">{s.l}</p>
                    <p className="mt-1 text-base font-black sm:text-lg">{s.v}</p>
                  </div>
                ))}
              </div>
              <div className="px-4 pb-4">
                <div className="rounded-2xl bg-gradient-to-r from-[#B9EB32]/20 to-transparent p-4">
                  <div className="mb-3 flex items-end justify-between gap-2">
                    <p className="text-xs font-semibold text-white/60">Repeat visits this week</p>
                    <p className="text-sm font-black text-[#B9EB32]">+18%</p>
                  </div>
                  <div className="flex h-16 items-end gap-1.5">
                    {[28, 40, 34, 52, 46, 68, 74, 61, 80, 72, 88, 96].map((h, i) => (
                      <div key={i} className="flex-1 rounded-t-md bg-[#B9EB32]" style={{ height: `${h}%`, opacity: 0.35 + i * 0.05 }} />
                    ))}
                  </div>
                </div>
              </div>
            </div>

            <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:mt-0 xl:block">
              <div className="lp-float-slow rounded-[24px] border border-white/10 bg-[#000820] p-4 shadow-[0_20px_50px_rgba(0,0,0,0.5)] xl:absolute xl:bottom-8 xl:right-0 xl:w-[250px]">
                <div className="flex items-center justify-between">
                  <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-[#B9EB32]">Member card</p>
                  <ShieldCheck className="h-4 w-4 text-[#B9EB32]" />
                </div>
                <p className="mt-5 text-xl font-black">Ayesha Khan</p>
                <p className="text-xs text-[#88C8FF]">Gold · spend-based tier</p>
                <div className="mt-4 h-1.5 overflow-hidden rounded-full bg-white/10">
                  <div className="h-full w-[72%] rounded-full bg-[#B9EB32]" />
                </div>
                <p className="mt-2 text-[10px] uppercase tracking-wider text-white/40">Progress to Platinum</p>
              </div>

              <div className="rounded-2xl border border-white/10 bg-white px-4 py-3 text-[#000820] shadow-xl xl:absolute xl:bottom-28 xl:left-2">
                <p className="text-[10px] font-bold uppercase tracking-wider text-[#487898]">Sale posted</p>
                <p className="text-sm font-black">+125 pts · INV-20418</p>
              </div>
            </div>
          </div>
        </div>

        <div className="relative overflow-hidden border-y border-white/10 bg-white/[0.03] py-3">
          <div className="lp-marquee flex w-max gap-10 whitespace-nowrap text-xs font-bold uppercase tracking-[0.2em] text-white/50">
            {[...marquee, ...marquee].map((item, i) => (
              <span key={`${item}-${i}`} className="flex items-center gap-10">
                {item}
                <span className="h-1.5 w-1.5 rounded-full bg-[#B9EB32]" />
              </span>
            ))}
          </div>
        </div>
      </section>

      {/* Channels */}
      <section id="channels" className="scroll-mt-24 bg-white py-16 sm:py-24">
        <div className="mx-auto max-w-6xl px-5 sm:px-8">
          <p className="text-center text-[11px] font-black uppercase tracking-[0.22em] text-[#487898]">One program</p>
          <h2 className="mx-auto mt-3 max-w-3xl text-center text-[28px] font-black tracking-tight sm:text-5xl">
            Every sales system,{' '}
            <span className="italic font-semibold" style={{ fontFamily: 'Fraunces, Georgia, serif' }}>
              one loyalty record.
            </span>
          </h2>
          <div className="mt-14 grid items-stretch gap-5 lg:grid-cols-[1fr_auto_1fr]">
            <article className="group relative overflow-hidden rounded-[32px] bg-[#000820] p-8 text-white shadow-[0_24px_60px_rgba(0,8,32,0.18)]">
              <div className="absolute -right-8 -top-8 h-32 w-32 rounded-full bg-[#88C8FF]/20 blur-2xl transition group-hover:bg-[#88C8FF]/35" />
              <div className="mb-6 flex h-12 w-12 items-center justify-center rounded-2xl bg-white/10">
                <Smartphone className="h-5 w-5 text-[#88C8FF]" />
              </div>
              <h3 className="text-2xl font-black">Online & inbox</h3>
              <p className="mt-3 max-w-sm text-sm leading-relaxed text-white/65">
                Welcome mail, transaction receipts and survey links leave automatically. The customer record stays current after every message.
              </p>
              <div className="mt-8 space-y-2">
                {['Welcome email queued', 'Receipt + survey sent', 'Feedback received'].map((row) => (
                  <div key={row} className="flex items-center justify-between rounded-xl bg-white/5 px-3 py-2 text-xs">
                    <span>{row}</span>
                    <Zap className="h-3.5 w-3.5 text-[#B9EB32]" />
                  </div>
                ))}
              </div>
            </article>
            <div className="flex items-center justify-center">
              <div className="flex h-14 w-14 items-center justify-center rounded-full bg-[#B9EB32] text-2xl font-black shadow-[0_0_30px_rgba(185,235,50,0.45)]">
                +
              </div>
            </div>
            <article className="group relative overflow-hidden rounded-[32px] border border-[#E8EEF3] bg-[#F7F4EE] p-8 shadow-[0_16px_40px_rgba(0,8,32,0.06)]">
              <div className="absolute -left-8 -bottom-8 h-32 w-32 rounded-full bg-[#B9EB32]/25 blur-2xl" />
              <div className="mb-6 flex h-12 w-12 items-center justify-center rounded-2xl bg-white shadow-sm">
                <ShoppingBag className="h-5 w-5" />
              </div>
              <h3 className="text-2xl font-black">Any POS or checkout</h3>
              <p className="mt-3 max-w-sm text-sm leading-relaxed text-[#4A5B6C]">
                Enrol with OTP, post the sale, earn points, redeem with a second OTP — from the till, the store, or any connected checkout.
              </p>
              <div className="mt-8 rounded-2xl bg-white p-4 shadow-sm">
                <div className="flex items-center justify-between text-xs font-bold text-[#487898]">
                  <span>Checkout</span>
                  <span className="text-[#000820]">Gold member</span>
                </div>
                <div className="mt-3 flex items-end justify-between">
                  <p className="text-2xl font-black">12,500.00</p>
                  <p className="text-sm font-black text-[#3F5A10]">+125 pts</p>
                </div>
              </div>
            </article>
          </div>
          <div className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {connectors.map((item) => (
              <article key={item.title} className="rounded-[24px] border border-[#E8EEF3] bg-[#F7F4EE] p-5">
                <h3 className="text-base font-black">{item.title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-[#4A5B6C]">{item.body}</p>
              </article>
            ))}
          </div>
        </div>
      </section>

      <section className="bg-[#000820] py-6">
        <p className="px-5 text-center text-[13px] font-semibold leading-relaxed tracking-wide text-[#B9EB32] sm:text-lg">
          Understand customers. Manage loyalty. Connect channels.
        </p>
      </section>

      {/* Features bento */}
      <section id="features" className="scroll-mt-24 py-16 sm:py-24">
        <div className="mx-auto max-w-6xl px-5 sm:px-8">
          <h2 className="max-w-3xl text-[28px] font-black tracking-tight sm:text-5xl">
            Tiers, rewards and customer groups across{' '}
            <span className="italic font-semibold text-[#3F5A10]" style={{ fontFamily: 'Fraunces, Georgia, serif' }}>
              every sales channel.
            </span>
          </h2>
          <p className="mt-4 max-w-2xl text-[16px] leading-relaxed text-[#4A5B6C]">
            Built for brands that sell through more than one system. Same customer, same points, same history.
          </p>

          <div className="mt-12 grid gap-4 md:grid-cols-6">
            <article className="relative overflow-hidden rounded-[28px] bg-[#000820] p-7 text-white md:col-span-4">
              <p className="text-[11px] font-black uppercase tracking-[0.2em] text-[#B9EB32]">Tier ladder</p>
              <h3 className="mt-2 text-2xl font-black">A path shoppers can see</h3>
              <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
                {tiers.map((t) => (
                  <div key={t.name} className={`rounded-2xl px-4 py-4 ${t.tone}`}>
                    <p className="text-sm font-black">{t.name}</p>
                    <p className="mt-1 text-[11px] opacity-70">PKR {t.pts}</p>
                  </div>
                ))}
              </div>
            </article>
            <article className="rounded-[28px] border border-[#E8E2D6] bg-white p-7 md:col-span-2">
              <div className="mb-4 flex h-11 w-11 items-center justify-center rounded-2xl bg-[#F4FCE3]">
                <Gift className="h-5 w-5" />
              </div>
              <h3 className="text-xl font-black">Redeem 1 pt = 1 PKR</h3>
              <p className="mt-2 text-sm leading-relaxed text-[#4A5B6C]">Earn a tier percentage of spend. Redeem at the till, confirmed with OTP before points move.</p>
            </article>
            {features.map((item) => (
              <article
                key={item.title}
                className="group relative overflow-hidden rounded-[28px] border border-[#E8E2D6] bg-white p-6 shadow-[0_10px_30px_rgba(0,8,32,0.04)] transition hover:-translate-y-1 hover:shadow-[0_18px_40px_rgba(0,8,32,0.08)] md:col-span-2"
              >
                <div className={`pointer-events-none absolute inset-0 bg-gradient-to-br ${item.accent} opacity-0 transition group-hover:opacity-100`} />
                <div className="relative">
                  <div className="mb-4 flex h-11 w-11 items-center justify-center rounded-2xl bg-[#F4FCE3]">
                    <item.icon className="h-5 w-5 text-[#000820]" />
                  </div>
                  <h3 className="text-lg font-black">{item.title}</h3>
                  <p className="mt-2 text-sm leading-relaxed text-[#4A5B6C]">{item.body}</p>
                </div>
              </article>
            ))}
          </div>
        </div>
      </section>

      {/* How it works */}
      <section id="how-it-works" className="scroll-mt-24 bg-white py-16 sm:py-24">
        <div className="mx-auto max-w-6xl px-5 sm:px-8">
          <h2 className="text-[28px] font-black tracking-tight sm:text-5xl">
            Understand.{' '}
            <span className="italic font-semibold" style={{ fontFamily: 'Fraunces, Georgia, serif' }}>
              Recognise. Connect.
            </span>
          </h2>
          <div className="mt-12 grid gap-5 md:grid-cols-3">
            {[
              { n: '01', icon: Users, title: 'See who comes back', body: 'Profiles, visit history and segments show who spends, who churns, and who is ready for a reward.' },
              { n: '02', icon: Star, title: 'Make loyalty visible', body: 'Tiers, points and redemptions sit next to the sale, so staff and shoppers both see the value.' },
              { n: '03', icon: MonitorSmartphone, title: 'One program, every system', body: 'POS, online stores, custom apps, surveys, email and WhatsApp all write to the same loyalty record.' },
            ].map((item) => (
              <article key={item.n} className="overflow-hidden rounded-[28px] border border-[#E8EEF3] bg-[#F7F4EE]">
                <div className="relative flex h-44 items-center justify-center overflow-hidden bg-[#000820]">
                  <div className="absolute inset-0 lp-grid opacity-50" />
                  <div className="relative flex h-16 w-16 items-center justify-center rounded-full bg-[#B9EB32] shadow-[0_0_30px_rgba(185,235,50,0.45)]">
                    <item.icon className="h-7 w-7 text-[#000820]" />
                  </div>
                  <span className="absolute left-5 top-5 text-xs font-black tracking-[0.2em] text-[#B9EB32]">{item.n}</span>
                </div>
                <div className="p-6">
                  <h3 className="text-xl font-black">{item.title}</h3>
                  <p className="mt-2 text-sm leading-relaxed text-[#4A5B6C]">{item.body}</p>
                </div>
              </article>
            ))}
          </div>
        </div>
      </section>

      <section className="relative overflow-hidden bg-[#000820] px-5 py-24 text-center sm:px-8">
        <div className="pointer-events-none absolute inset-0 lp-grid opacity-40" />
        <div className="pointer-events-none absolute left-1/2 top-0 h-64 w-64 -translate-x-1/2 rounded-full bg-[#B9EB32]/20 blur-[90px]" />
        <p className="relative text-[11px] font-black uppercase tracking-[0.22em] text-[#B9EB32]">Ready when you are</p>
        <h2 className="relative mx-auto mt-4 max-w-3xl text-[28px] font-black text-white sm:text-5xl">
          Make every purchase the start of something{' '}
          <span className="italic font-semibold text-[#B9EB32]" style={{ fontFamily: 'Fraunces, Georgia, serif' }}>
            longer.
          </span>
        </h2>
        <p className="relative mx-auto mt-4 max-w-lg text-sm leading-relaxed text-white/60">
          Sign in to manage customers, tiers, segments and notifications for your stores.
        </p>
        <Link
          href={primaryHref}
          className="relative mt-8 inline-flex h-12 items-center gap-2 rounded-full bg-[#B9EB32] px-7 text-sm font-black text-[#000820] shadow-[0_12px_40px_rgba(185,235,50,0.35)] hover:bg-[#c8f24d]"
        >
          {user ? 'Open dashboard' : 'Login'}
          <ArrowRight className="h-4 w-4" />
        </Link>
      </section>

      <footer className="bg-[#00040f] px-5 py-10 text-[#8AA0B5] sm:px-8">
        <div className="mx-auto flex max-w-6xl flex-col gap-6 sm:flex-row sm:items-center sm:justify-between">
          <Image src="/brand/logo-white.png" alt="Loyalty Plus" width={150} height={32} className="h-7 w-auto object-contain object-left" />
          <div className="flex flex-wrap gap-5 text-sm font-semibold">
            <a href="#features" className="hover:text-white">Features</a>
            <Link href="/login" className="hover:text-white">Login</Link>
            <a href="#how-it-works" className="hover:text-white">How it works</a>
          </div>
          <p className="text-xs">© {new Date().getFullYear()} Loyalty Plus</p>
        </div>
      </footer>
    </div>
  );
}
