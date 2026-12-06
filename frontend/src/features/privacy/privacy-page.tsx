// Public privacy notice and retention rule. No sign-in needed: shop owners don't have accounts.
// If what the app stores or deletes changes, update this page too.
import type { ReactNode } from "react";
import { Link } from "react-router";
import Logo from "../../assets/hair2harvest-logo.svg";

const UPDATED = "6 December 2026";

const COLLECTED = [
  ["People with an account", "Name, email, mobile number, role, password (stored only as a scrambled hash), optional profile photo and ID document."],
  ["Shop contributors", "Shop name, owner name, phone, optional email, address and map location, and the signed consent form."],
  ["Collections", "Pickup dates, number of sacks, who collected, notes and a proof photo."],
  ["Security records", "Actions taken in the system, with time and network address. Failed sign-ins also record the browser used."],
];

const ACCESS = [
  ["ID documents", "Super Admins and Admins."],
  ["Consent forms", "Super Admins, Admins and Operators."],
  ["Account list", "Super Admins and Admins."],
  ["Shop and pickup records", "Signed-in Hair2Harvest users."],
  ["Activity log", "Super Admins and Admins. Each person can see their own recent activity."],
];

const SERVICES = [
  ["Vercel", "Hosts the website and stores uploaded files privately."],
  ["MongoDB Atlas", "Stores the database."],
  ["Gmail", "Delivers emails."],
  ["TextBee", "Delivers text messages."],
  ["Upstash", "Counts requests to stop abuse, using network address and email."],
  ["OpenStreetMap", "Looks up shop addresses and draws maps."],
];

// [data, how long, how it happens]
const RETENTION = [
  ["Staff ID document", "While the account is in use. Removed within 30 days after the person leaves.", "Deleted automatically when the account is deleted; otherwise an administrator removes it."],
  ["Shop consent form", "While the shop participates. Deleted within 1 year after the shop is archived.", "An administrator deletes the archived shop, which deletes the file."],
  ["Account details and profile photo", "While the account exists.", "Deleted with the account. A photo can be removed at any time."],
  ["Sign-in codes", "A few minutes (10 by default).", "Expire automatically."],
  ["Failed sign-in details", "Until the next successful sign-in, lockout or password reset.", "Cleared automatically. For an email with no account, only a scrambled count is kept, for about a day."],
  ["Pickup records and proof photos", "Kept as collection and research records.", "No automatic deletion."],
  ["Activity log", "Kept for security and accountability, including after an account is deleted.", "No automatic deletion."],
];

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-3">
      <h2 className="text-lg font-semibold">{title}</h2>
      {children}
    </section>
  );
}

function Pairs({ rows }: { rows: string[][] }) {
  return (
    <dl className="divide-y rounded-xl border border-[#E3DBBB]">
      {rows.map(([term, detail]) => (
        <div key={term} className="grid gap-1 p-3 sm:grid-cols-[12rem_1fr] sm:gap-4">
          <dt className="font-medium">{term}</dt>
          <dd className="text-gray-600">{detail}</dd>
        </div>
      ))}
    </dl>
  );
}

export default function PrivacyPage() {
  return (
    <main className="min-h-screen bg-white px-5 py-10 font-poppins text-sm leading-relaxed text-[#41431B]">
      <div className="mx-auto flex max-w-3xl flex-col gap-8">
        <header className="space-y-2">
          <img src={Logo} alt="Hair2Harvest logo" className="size-14 object-contain" />
          <h1 className="text-2xl font-semibold">Privacy Notice</h1>
          <p className="text-gray-500">Last updated {UPDATED}</p>
          <p>
            Hair2Harvest collects hair waste from partner shops for composting research. This notice explains what personal
            information we keep, why, and for how long, following the Data Privacy Act of 2012 (Republic Act No. 10173).
          </p>
        </header>

        <Section title="What we collect">
          <Pairs rows={COLLECTED} />
        </Section>

        <Section title="Why we collect it">
          <ul className="list-disc space-y-1 pl-5">
            <li>To give people access to the system and keep their accounts safe.</li>
            <li>To confirm the identity of staff.</li>
            <li>To keep proof that a shop agreed to take part.</li>
            <li>To schedule pickups and send related texts and emails.</li>
            <li>To record collections for the composting research.</li>
          </ul>
          <p>We don't sell personal information or use it for advertising.</p>
        </Section>

        <Section title="Who can see it">
          <Pairs rows={ACCESS} />
        </Section>

        <Section title="Services that process it for us">
          <Pairs rows={SERVICES} />
        </Section>

        <Section title="How long we keep it (retention rule)">
          <div className="divide-y rounded-xl border border-[#E3DBBB]">
            {RETENTION.map(([data, period, how]) => (
              <div key={data} className="space-y-1 p-3">
                <h3 className="font-medium">{data}</h3>
                <p>{period}</p>
                <p className="text-gray-500">{how}</p>
              </div>
            ))}
          </div>
          <p>Downloaded or exported copies must be deleted once they are no longer needed.</p>
        </Section>

        <Section title="Your rights">
          <p>
            You may ask to be told how your information is used, to see or get a copy of it, to correct it, to object to its
            use, or to have it blocked or deleted. You may also complain to the National Privacy Commission.
          </p>
          <p>To use these rights, contact your Hair2Harvest administrator.</p>
        </Section>

        <Link to="/" className="font-medium text-[#41431B] underline">
          Back to Hair2Harvest
        </Link>
      </div>
    </main>
  );
}
