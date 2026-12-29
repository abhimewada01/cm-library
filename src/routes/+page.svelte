<script lang="ts">
  import { ArrowRight, BookOpenCheck, CalendarCheck2, CreditCard, MapPin, UsersRound } from 'lucide-svelte';
  let { data } = $props();
</script>

<main>
  <section class="relative overflow-hidden bg-gradient-to-br from-forest-950 via-forest-900 to-forest-800 text-white">
    <div class="pointer-events-none absolute -right-36 -top-44 size-[34rem] rounded-full border border-white/10"></div>
    <div class="pointer-events-none absolute -right-8 -top-16 size-[24rem] rounded-full border border-white/10"></div>
    <div class="mx-auto grid max-w-7xl items-center gap-12 px-5 py-20 md:grid-cols-[1.05fr_.95fr] md:px-8 md:py-28">
      <div class="relative z-10">
        <div class="mb-6 inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/10 px-4 py-2 text-xs font-bold uppercase tracking-[.16em] text-emerald-100"><BookOpenCheck size={15}/> Your library, connected</div>
        <h1 class="max-w-2xl text-5xl font-black leading-[1.04] tracking-[-.055em] md:text-7xl">Make room for <span class="text-lime-300">learning.</span></h1>
        <p class="mt-6 max-w-xl text-lg leading-8 text-emerald-50/80">A simpler way for libraries and students to stay connected. Find your library, manage memberships, track attendance and keep fees clear.</p>
        <div class="mt-9 flex flex-wrap gap-3"><a href="/libraries" class="inline-flex items-center gap-2 rounded-xl bg-lime-400 px-6 py-4 font-bold text-forest-950 hover:bg-lime-300">Explore libraries <ArrowRight size={18}/></a><a href="/login" class="rounded-xl border border-white/25 px-6 py-4 font-bold text-white hover:bg-white/10">Sign in</a></div>
        <div class="mt-9 flex flex-wrap gap-x-5 gap-y-3 text-sm text-emerald-50/70"><span class="inline-flex items-center gap-2"><UsersRound size={16}/> Members</span><span class="inline-flex items-center gap-2"><CalendarCheck2 size={16}/> Attendance</span><span class="inline-flex items-center gap-2"><CreditCard size={16}/> Fee records</span></div>
      </div>
      <div class="relative mx-auto w-full max-w-lg rounded-[2rem] border border-white/50 bg-white p-5 text-slate-800 shadow-2xl shadow-black/20 md:rotate-2 md:p-7">
        <div class="flex items-center justify-between border-b border-slate-100 pb-5"><div class="flex items-center gap-3"><span class="grid size-11 place-items-center rounded-2xl bg-emerald-50 text-emerald-700"><BookOpenCheck size={23}/></span><div><b class="block">Library dashboard</b><small class="text-slate-500">Your library at a glance</small></div></div><span class="rounded-full bg-emerald-50 px-3 py-1 text-xs font-bold text-emerald-700">ACTIVE</span></div>
        <div class="mt-5 grid grid-cols-2 gap-3"><div class="rounded-2xl bg-emerald-50 p-4"><small class="text-slate-500">Active members</small><b class="mt-2 block text-3xl text-forest-900">128</b></div><div class="rounded-2xl bg-lime-50 p-4"><small class="text-slate-500">Seats in use</small><b class="mt-2 block text-3xl text-forest-900">86</b></div></div>
        <div class="mt-4 rounded-2xl border border-slate-100 p-4"><div class="flex items-center justify-between"><span class="font-bold">Today’s attendance</span><span class="text-sm text-slate-500">9:00 AM – 7:00 PM</span></div><div class="mt-4 flex h-16 items-end gap-2">{#each [42,61,48,76,55,88,68,96,74,83,60,72] as height}<div class="flex-1 rounded-t-md bg-gradient-to-t from-emerald-700 to-lime-400" style={`height:${height}%`}></div>{/each}</div></div>
      </div>
    </div>
  </section>

  <section id="features" class="mx-auto max-w-7xl px-5 py-20 md:px-8 md:py-24">
    <div class="max-w-2xl"><p class="text-xs font-black uppercase tracking-[.18em] text-emerald-700">Everything in one place</p><h2 class="mt-3 text-4xl font-black tracking-tight text-forest-950 md:text-5xl">Made for the daily rhythm of a library.</h2><p class="mt-4 leading-7 text-slate-600">Students and library admins use connected accounts backed by the same library records.</p></div>
    <div class="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      {#each [{icon: MapPin, title:'Find your library', text:'Browse approved locations, seat capacity and current membership.'}, {icon:UsersRound,title:'Manage memberships',text:'Review requests, assign seats and manage student accounts.'}, {icon:CalendarCheck2,title:'Track attendance',text:'Use a library QR code for fast check-in and attendance history.'}, {icon:CreditCard,title:'Keep fee records clear',text:'Record payments and expenses, then review monthly summaries.'}, {icon:BookOpenCheck,title:'Share useful updates',text:'Post notices and keep students informed about library updates.'}, {icon:ArrowRight,title:'Use web or mobile',text:'Access your library from the website or the Android app.'}] as item}
        <article class="rounded-3xl border border-emerald-950/10 bg-white p-6 shadow-sm"><span class="grid size-12 place-items-center rounded-2xl bg-emerald-50 text-emerald-700"><item.icon size={22}/></span><h3 class="mt-5 text-lg font-extrabold text-forest-950">{item.title}</h3><p class="mt-2 text-sm leading-6 text-slate-600">{item.text}</p></article>
      {/each}
    </div>
  </section>

  <section class="bg-emerald-50/70 py-16"><div class="mx-auto max-w-7xl px-5 md:px-8"><div class="flex flex-wrap items-end justify-between gap-5"><div><p class="text-xs font-black uppercase tracking-[.18em] text-emerald-700">Approved locations</p><h2 class="mt-2 text-3xl font-black text-forest-950">Find a library near you.</h2></div><a href="/libraries" class="font-bold text-emerald-800">View all libraries →</a></div>
    {#if data.serviceAvailable && data.libraries.length}<div class="mt-7 grid gap-4 md:grid-cols-3">{#each data.libraries as library}<article class="rounded-3xl border border-emerald-950/10 bg-white p-5"><h3 class="font-extrabold text-forest-950">{library.name}</h3><p class="mt-2 flex items-center gap-1.5 text-sm text-slate-500"><MapPin size={15}/>{library.place}</p><div class="mt-5 flex gap-5 text-sm"><span><b>{library.seatCount}</b> seats</span><span><b>{library.activeMembers}</b> members</span></div></article>{/each}</div>{:else}<p class="mt-7 rounded-2xl border border-emerald-950/10 bg-white p-5 text-sm text-slate-600">{data.serviceAvailable ? 'No approved libraries are listed yet.' : 'Library details are temporarily unavailable.'}</p>{/if}
  </div></section>
</main>
