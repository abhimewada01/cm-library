<script lang="ts">
  import { BookOpenCheck, UsersRound, CreditCard, CalendarCheck2 } from 'lucide-svelte';
  let { data } = $props();
</script>
<svelte:head><title>Admin dashboard · KitabSetu</title></svelte:head>
<main class="mx-auto max-w-7xl px-5 py-12 md:px-8"><p class="text-sm font-bold text-emerald-700">Library workspace</p><h1 class="mt-2 text-4xl font-black text-forest-950">Welcome, {data.user.name}</h1><p class="mt-3 text-slate-600">Manage members, attendance and library records from one place.</p><div class="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">{#each [{icon:UsersRound,title:'Members'},{icon:CalendarCheck2,title:'Attendance'},{icon:CreditCard,title:'Fees & expenses'},{icon:BookOpenCheck,title:'Library settings'}] as item}<article class="rounded-3xl border border-emerald-950/10 bg-white p-6"><item.icon class="text-emerald-700" size={23}/><h2 class="mt-4 font-extrabold text-forest-950">{item.title}</h2><p class="mt-2 text-sm text-slate-500">Workspace section ready for feature migration.</p></article>{/each}</div></main>
