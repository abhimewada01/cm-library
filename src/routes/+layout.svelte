<script lang="ts">
  import '../app.css';
  import { BookOpenCheck, Menu } from 'lucide-svelte';
  let { children } = $props();
</script>

<svelte:head>
  <title>KitabSetu — Your library, connected</title>
  <meta name="description" content="Connected library memberships, seats, attendance and fee records for students and library teams." />
  <meta name="theme-color" content="#103c25" />
</svelte:head>

<header class="border-b border-emerald-950/10 bg-white/90">
  <div class="mx-auto flex max-w-7xl items-center justify-between px-5 py-4 md:px-8">
    <a href="/" class="flex items-center gap-3 no-underline">
      <span class="grid size-11 place-items-center rounded-2xl bg-emerald-50 text-emerald-700"><BookOpenCheck size={24} strokeWidth={2.2} /></span>
      <span><strong class="block text-lg tracking-tight text-forest-950">KitabSetu</strong><small class="block text-[10px] font-bold uppercase tracking-[.18em] text-slate-500">Library Management</small></span>
    </a>
    <nav class="hidden items-center gap-7 text-sm font-semibold text-slate-600 md:flex">
      <a class="hover:text-emerald-800" href="/#features">Features</a>
      <a class="hover:text-emerald-800" href="/libraries">Libraries</a>
      <a class="hover:text-emerald-800" href="/privacy">Privacy</a>
      <a class="rounded-xl bg-forest-900 px-5 py-3 text-white hover:bg-forest-800" href="/login">Sign in</a>
    </nav>
    <a class="grid size-10 place-items-center rounded-xl bg-emerald-50 text-forest-900 md:hidden" href="/login" aria-label="Sign in"><Menu size={21}/></a>
  </div>
</header>

{@render children()}

<footer class="border-t border-emerald-950/10 bg-white">
  <div class="mx-auto flex max-w-7xl flex-col gap-3 px-5 py-8 text-sm text-slate-500 md:flex-row md:items-center md:justify-between md:px-8">
    <span>© {new Date().getFullYear()} KitabSetu</span>
    <div class="flex gap-5"><a href="/privacy">Privacy policy</a><a href="/login">Sign in</a></div>
  </div>
</footer>
