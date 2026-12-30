<script lang="ts">
  import { UserPlus } from 'lucide-svelte';
  let { data, form } = $props();
</script>

<svelte:head><title>Create a student account · KitabSetu</title></svelte:head>
<main class="mx-auto max-w-2xl px-5 py-12 md:py-16">
  <section class="rounded-[2rem] border border-emerald-950/10 bg-white p-7 shadow-xl shadow-emerald-950/5 md:p-10">
    <p class="text-xs font-black uppercase tracking-[.18em] text-emerald-700">Student membership</p>
    <h1 class="mt-3 text-4xl font-black text-forest-950">Join your library.</h1>
    <p class="mt-3 text-slate-600">Create an account to request access to an approved library.</p>
    {#if form?.error}<p role="alert" class="mt-5 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800">{form.error}</p>{/if}
    <form method="POST" class="mt-7 grid gap-4">
      <label class="grid gap-2 text-sm font-bold">Full name<input name="name" required minlength="2" class="rounded-xl border border-slate-300 px-4 py-3 font-normal" /></label>
      <label class="grid gap-2 text-sm font-bold">Student mobile number<input name="mobile" type="tel" inputmode="numeric" autocomplete="tel" required pattern="(?:(?:\+91|91|0)[ -]?)?[6-9][0-9]{9}" class="rounded-xl border border-slate-300 px-4 py-3 font-normal" /></label>
      <label class="grid gap-2 text-sm font-bold">Aadhaar number (12 digits)<input name="aadhaar" type="password" inputmode="numeric" autocomplete="off" required minlength="12" maxlength="12" pattern="[0-9]{12}" class="rounded-xl border border-slate-300 px-4 py-3 font-normal" /><small class="font-normal text-slate-500">Encrypted when stored. Admins only see the last 4 digits.</small></label>
      <label class="grid gap-2 text-sm font-bold">Parent / guardian mobile<input name="parentMobile" type="tel" inputmode="numeric" autocomplete="tel" pattern="(?:(?:\+91|91|0)[ -]?)?[6-9][0-9]{9}" class="rounded-xl border border-slate-300 px-4 py-3 font-normal" /></label>
      <label class="grid gap-2 text-sm font-bold">Emergency contact mobile (if no parent number)<input name="emergencyMobile" type="tel" inputmode="numeric" autocomplete="tel" pattern="(?:(?:\+91|91|0)[ -]?)?[6-9][0-9]{9}" class="rounded-xl border border-slate-300 px-4 py-3 font-normal" /><small class="font-normal text-slate-500">Provide at least one parent or emergency number.</small></label>
      <label class="flex gap-3 text-sm leading-6 text-slate-700"><input name="whatsappOptIn" type="checkbox" class="mt-1 accent-emerald-700" />I agree to receive fee reminders on WhatsApp.</label>
      <label class="grid gap-2 text-sm font-bold">Approved library<select name="libraryId" required class="rounded-xl border border-slate-300 bg-white px-4 py-3 font-normal"><option value="">Choose a library</option>{#each data.libraries as library}<option value={library.id}>{library.name} · {library.place}</option>{/each}</select></label>
      <label class="grid gap-2 text-sm font-bold">Create PIN<input name="pin" type="password" minlength="4" autocomplete="new-password" required class="rounded-xl border border-slate-300 px-4 py-3 font-normal" /></label>
      <label class="flex gap-3 text-sm leading-6 text-slate-700"><input name="privacyAccepted" type="checkbox" required class="mt-1 accent-emerald-700" />I have read and agree to the <a href="/privacy">privacy policy</a> and terms.</label>
      <label class="flex gap-3 text-sm leading-6 text-slate-700"><input name="ageConfirmed" type="checkbox" required class="mt-1 accent-emerald-700" />I meet the applicable age requirement, or my parent/guardian has reviewed and authorized this account.</label>
      <button class="mt-2 inline-flex items-center justify-center gap-2 rounded-xl bg-forest-900 px-5 py-3.5 font-bold text-white"><UserPlus size={18} /> Request registration</button>
    </form>
    <p class="mt-6 text-center text-sm text-slate-500">Already have an account? <a class="font-bold text-emerald-800" href="/login">Sign in</a></p>
  </section>
</main>
