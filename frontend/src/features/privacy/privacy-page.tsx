// Public privacy notice and retention rule. No sign-in needed: shop owners don't have accounts.
// Keep it to what people need to know. Don't describe how the system is built or secured here.
import type { ReactNode } from "react";
import { Link } from "react-router";
import Logo from "../../assets/hair2harvest-logo.svg";

const UPDATED = "6 December 2026";

const COLLECTED = [
  ["Partner shops", "Shop name, owner name, phone number, optional email, address, and the signed consent form."],
  ["Team members", "Name, contact details, and an ID document where one is requested."],
  ["Collections", "Pickup dates, number of sacks collected, notes, and a proof photo."],
];

// [data, how long, how it happens]
const RETENTION = [
  ["ID document", "Kept while the person is part of the team, and deleted within 30 days after they leave.", "Deleted when the person's record is deleted, or earlier on request."],
  ["Shop consent form", "Kept while the shop takes part, and deleted within 1 year after the shop stops participating.", "Deleted together with the shop's record."],
  ["Pickup records and proof photos", "Kept as collection and research records.", "Not deleted automatically."],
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
            <li>To keep proof that a shop agreed to take part.</li>
            <li>To confirm the identity of team members.</li>
            <li>To schedule pickups and contact shops and team members about them.</li>
            <li>To record collections for the composting research.</li>
          </ul>
        </Section>

        <Section title="Who can see it">
          <p>
            Only authorised Hair2Harvest personnel can see your information. We don't sell it or use it for advertising. We use
            trusted service providers to store information and send messages, and they may only handle it on our behalf.
          </p>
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
          <p>Copies that are downloaded or printed must be destroyed once they are no longer needed.</p>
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
