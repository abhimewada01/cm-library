<script lang="ts">
  import { BookOpenCheck, MessageCircle, UsersRound } from 'lucide-svelte';
  let { data, form } = $props();
  let feeMonth = $state(new Date().toISOString().slice(0, 7));
  let reminderBusy = $state(false);
  let reminderResult = $state('');
  let temporaryPins = $state<Record<string, string>>({});
  let pinErrors = $state<Record<string, string>>({});
  let pinBusy = $state<string | null>(null);

  async function resetStudentPin(id: string, name: string) {
    if (!confirm(`Reset ${name}'s PIN? Their current sessions will end.`)) return;
    pinBusy = id;
    pinErrors[id] = '';
    temporaryPins[id] = '';
    try {
      const response = await fetch(`/api/admin/students/${encodeURIComponent(id)}/reset-pin`, { method: 'POST' });
      const result = await response.json();
      if (!response.ok) throw new Error(result.message || 'Could not reset student PIN.');
      temporaryPins[id] = result.temporaryPin;
    } catch (cause) {
      pinErrors[id] = cause instanceof Error ? cause.message : 'Could not reset student PIN.';
    } finally {
      pinBusy = null;
    }
  }

  async function sendReminders() {
    if (!confirm(`Send WhatsApp fee reminders for ${feeMonth} to students who opted in and still have a balance?`)) return;
    reminderBusy = true;
    reminderResult = '';
    try {
      const response = await fetch('/api/admin/fees/whatsapp-reminders', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ feeMonth }) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.message || result.error || 'Could not send reminders.');
      reminderResult = `Sent ${result.sent}; failed ${result.failed}; opted-in students due: ${result.eligible}.`;
    } catch (cause) {
      reminderResult = cause instanceof Error ? cause.message : 'Could not send reminders.';
    } finally {
      reminderBusy = false;
    }
  }
</script>

<svelte:head><title>Admin dashboard · KitabSetu</title></svelte:head>
<main class="mx-auto max-w-7xl px-5 py-12 md:px-8">
  <p class="text-sm font-bold text-emerald-700">Library workspace</p>
  <h1 class="mt-2 text-4xl font-black text-forest-950">Welcome, {data.user.name}</h1>
  {#if form?.error}<p role="alert" class="mt-5 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800">{form.error}</p>{/if}
  {#if form?.success}<p role="status" class="mt-5 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900">{form.success}</p>{/if}
  {#if data.library}
    <p class="mt-3 text-slate-600">{data.library.name} · {data.library.place}</p>
    <section class="mt-8 rounded-3xl border border-emerald-950/10 bg-white p-6">
      <div class="flex items-center gap-3"><BookOpenCheck class="text-emerald-700" size={23} /><div><h2 class="font-extrabold text-forest-950">Floors and seats</h2><p class="text-sm text-slate-500">Each floor has its own seat numbers and capacity.</p></div></div>
      <form method="POST" action="?/saveFloors" class="mt-5 grid gap-4 sm:grid-cols-[180px_1fr_auto] sm:items-end">
        <label class="grid gap-2 text-sm font-bold">Number of floors<input name="floorCount" type="number" min="1" max="20" value={data.floors.length || data.library.floorCount} required class="rounded-xl border border-slate-300 px-4 py-3 font-normal" /></label>
        <label class="grid gap-2 text-sm font-bold">Seat capacity on each floor<input name="seatCounts" value={data.floors.map((floor) => floor.seatCount).join(',') || data.library.seatCount} required class="rounded-xl border border-slate-300 px-4 py-3 font-normal" /><small class="font-normal text-slate-500">Comma-separated by floor, e.g. 20, 24, 18.</small></label>
        <button class="rounded-xl bg-forest-900 px-5 py-3 font-bold text-white">Save layout</button>
      </form>
      <div class="mt-5 flex flex-wrap gap-2">{#each data.floors as floor}<span class="rounded-full bg-emerald-50 px-3 py-1.5 text-sm font-semibold text-emerald-900">{floor.floorName}: {floor.seatCount} seats</span>{/each}</div>
    </section>

    <section class="mt-6 rounded-3xl border border-emerald-950/10 bg-white p-6">
      <div class="flex flex-wrap items-end justify-between gap-4">
        <div class="flex items-center gap-3"><MessageCircle class="text-emerald-700" size={23} /><div><h2 class="font-extrabold text-forest-950">Unpaid fee reminders</h2><p class="text-sm text-slate-500">Sends individual WhatsApp reminders only to students who opted in.</p></div></div>
        <div class="flex flex-wrap items-end gap-3"><label class="grid gap-1 text-sm font-bold">Fee month<input type="month" bind:value={feeMonth} class="rounded-xl border border-slate-300 px-3 py-2 font-normal" /></label><button onclick={sendReminders} disabled={reminderBusy} class="rounded-xl bg-forest-900 px-5 py-3 font-bold text-white disabled:opacity-60">{reminderBusy ? 'Sending…' : 'Send reminders'}</button></div>
      </div>
      {#if reminderResult}<p role="status" class="mt-4 rounded-xl bg-slate-50 p-3 text-sm text-slate-700">{reminderResult}</p>{/if}
    </section>

    <section class="mt-6 rounded-3xl border border-emerald-950/10 bg-white p-6">
      <div class="flex items-center gap-3"><UsersRound class="text-emerald-700" size={23} /><div><h2 class="font-extrabold text-forest-950">Student seats</h2><p class="text-sm text-slate-500">Assign or update a student’s floor and seat. Aadhaar is encrypted; only its last four digits appear here.</p></div></div>
      {#if data.members.length}
        <div class="mt-5 grid gap-3">
          {#each data.members as member}
            <article class="rounded-2xl border border-slate-200 p-4">
              <div class="flex flex-wrap justify-between gap-2"><div><h3 class="font-bold text-forest-950">{member.name}</h3><p class="text-sm text-slate-600">{member.mobile || 'No mobile'} · Aadhaar ending {member.aadhaarLast4 || 'not provided'}</p><p class="text-xs text-slate-500">Parent {member.parentMobile || '—'} · Emergency {member.emergencyMobile || '—'} · {member.status}</p></div></div>
              <form method="POST" action="?/assignSeat" class="mt-3 flex flex-wrap items-end gap-3">
                <input type="hidden" name="studentId" value={member.id} />
                <label class="grid gap-1 text-xs font-bold">Floor<select name="floorNumber" required class="rounded-lg border border-slate-300 px-3 py-2 text-sm">{#each data.floors as floor}<option value={floor.floorNumber} selected={member.floorNumber === floor.floorNumber}>{floor.floorName} ({floor.seatCount})</option>{/each}</select></label>
                <label class="grid gap-1 text-xs font-bold">Seat<input name="seatNumber" type="number" min="1" max={Math.max(...data.floors.map((floor) => floor.seatCount), 1)} value={member.seatNumber || ''} required class="w-28 rounded-lg border border-slate-300 px-3 py-2 text-sm" /></label>
                <button disabled={!data.floors.length} class="rounded-lg bg-emerald-700 px-4 py-2 text-sm font-bold text-white disabled:opacity-50">Assign seat</button>
                <button type="button" onclick={() => resetStudentPin(member.id, member.name)} disabled={pinBusy === member.id} class="rounded-lg border border-slate-300 px-4 py-2 text-sm font-bold disabled:opacity-50">{pinBusy === member.id ? 'Resetting…' : 'Reset student PIN'}</button>
              </form>
              {#if temporaryPins[member.id]}<p role="status" class="mt-3 rounded-xl bg-amber-50 p-3 text-sm text-amber-950"><b>Temporary PIN (shown once):</b> <code class="select-all">{temporaryPins[member.id]}</code>. Give it to the student securely; they must change it after sign-in.</p>{/if}
              {#if pinErrors[member.id]}<p role="alert" class="mt-2 text-sm text-red-700">{pinErrors[member.id]}</p>{/if}
            </article>
          {/each}
        </div>
      {:else}<p class="mt-5 text-sm text-slate-500">No student accounts are registered yet.</p>{/if}
    </section>
  {:else}
    <p class="mt-6 rounded-2xl bg-amber-50 p-5 text-sm text-amber-900">No library is linked to this admin account yet.</p>
  {/if}
</main>
