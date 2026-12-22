// The security document: each threat, the control that handles it, and how it was checked.
// Keep it honest: mark a row "automated" only if backend/test/security.test.js really covers it.
import { ChevronLeft } from "lucide-react";
import { DashboardLink } from "@/features/dashboard-shell/components/navigation";
import { cn } from "@/lib/utils";

// automated: a test covers it. partial: a test covers part of it. review: read in the code only.
type Check = "automated" | "partial" | "review";
type Entry = { threat: string; control: string; check: Check; tested: string };

const LAST_RUN = "6 December 2026";

const CHECK_LABELS: Record<Check, string> = {
  automated: "Automated test",
  partial: "Partly tested",
  review: "Not yet tested",
};
const CHECK_TONES: Record<Check, string> = {
  automated: "bg-success/15 text-success",
  partial: "bg-primary/10 text-primary",
  review: "bg-secondary text-muted-foreground",
};

const SECTIONS: { title: string; entries: Entry[] }[] = [
  {
    title: "Signing in",
    entries: [
      {
        threat: "Someone guesses a password by trying many times",
        control:
          "Super Admins and Admins are permanently locked after repeated wrong passwords (5 by default), their sessions are revoked, and they must verify their password plus authenticator app to unlock. Other roles use a timed lockout.",
        check: "partial",
        tested:
          "Timed lockouts are covered by automated tests; permanent admin lockout and authenticator unlock require dedicated tests.",
      },
      {
        threat: "A script floods the sign-in or reset forms",
        control:
          "Request limits per minute: 8 per email and network address, 20 per address, 100 for the whole API.",
        check: "partial",
        tested:
          "The ninth sign-in request in a minute is refused. The other limits and the shared Upstash counter are not tested.",
      },
      {
        threat: "Weak passwords",
        control:
          "Length, upper and lowercase, number and optional symbol rules, set on the Security page.",
        check: "automated",
        tested:
          "Short, single-case and number-free passwords are rejected with the default rules.",
      },
      {
        threat: "A leaked database exposes passwords",
        control:
          "Passwords are stored as bcrypt hashes and left out of account data sent to the browser.",
        check: "partial",
        tested:
          "Account data is checked to contain no password. The hashing itself was reviewed in code.",
      },
      {
        threat: "A password an administrator chose stays in use",
        control:
          "New accounts, and accounts whose password an admin sets, must choose their own password before anything else works. The server refuses every other request until then.",
        check: "automated",
        tested:
          "Other requests are refused with a password-change message, the allowed ones work, and changing the password lifts it.",
      },
      {
        threat: "A stolen password is used to sign in",
        control:
          "Super Admins and Admins use a time-based authenticator code. Operators and other accounts requiring OTP continue to use email codes. First-time authenticator enrollment uses email verification.",
        check: "partial",
        tested:
          "Email codes work once, expire, and stop after 5 wrong guesses. Authenticator setup and sign-in are reviewed in code.",
      },
      {
        threat: "Someone finds out which emails have accounts",
        control:
          "Sign-in answers the same for real and unknown emails, including the attempts countdown and lockout. Forgot password still says “Invalid email” by design, and is rate limited.",
        check: "partial",
        tested:
          "Sign-in answers for a real and an unknown email are compared and match. Response times and forgot password are not covered.",
      },
    ],
  },
  {
    title: "Sessions and access",
    entries: [
      {
        threat: "A session is stolen or left open",
        control:
          "The session sits in a cookie page scripts can't read, expires, and ends on sign-out, deactivation or password change.",
        check: "automated",
        tested:
          "Tampered, signed-out, deactivated and outdated sessions are refused.",
      },
      {
        threat: "A password reset link is reused",
        control:
          "Reset links expire and stop working once the password changes.",
        check: "automated",
        tested: "A link made before a password change is refused.",
      },
      {
        threat: "A user does something their role doesn't allow",
        control:
          "The server checks the role on every protected request, not only the screen.",
        check: "partial",
        tested:
          "Account and security permissions are checked for all four roles. Not every route is tested.",
      },
      {
        threat:
          "An account manager takes over a Super Admin, or the last administrator is removed",
        control:
          "Super Admin roles cannot be changed. Deactivation requires the configured number of distinct Super Admin confirmations; nobody deletes themselves; one active Super Admin must remain.",
        check: "partial",
        tested:
          "Changing a Super Admin role, self-confirmation and direct deactivation are refused. The approval flow and last-administrator rule are covered in backend tests.",
      },
      {
        threat: "Private records are opened without signing in",
        control:
          "Accounts, shops, ID files and consent forms require a signed-in user with the right role.",
        check: "automated",
        tested: "Requests without a session are refused.",
      },
      {
        threat: "Another website acts as a signed-in user (CSRF)",
        control:
          "The cookie is not sent cross-site, and only the app's own address may call the API.",
        check: "partial",
        tested:
          "The cookie setting is tested. The allowed-address list was reviewed in code.",
      },
    ],
  },
  {
    title: "Data, files and records",
    entries: [
      {
        threat: "A harmful file is uploaded as an ID, consent form or photo",
        control:
          "The file's contents must match its type, and uploads are limited to 5 MB.",
        check: "partial",
        tested:
          "Disguised files are detected. The size limit was reviewed in code.",
      },
      {
        threat: "Typed text is used to change a database query",
        control: "Inputs are converted to plain text and validated before use.",
        check: "partial",
        tested:
          "A query sent in place of an email at sign-in is refused. Other forms are not tested.",
      },
      {
        threat: "Typed text runs as a script in a page or email",
        control:
          "The app displays text as text, emails escape it, and the API sends protective browser headers.",
        check: "partial",
        tested:
          "Email escaping and API headers are tested. Pages were reviewed in code.",
      },
      {
        threat: "Exported spreadsheets run hidden formulas",
        control: "CSV exports neutralise values that start like a formula.",
        check: "review",
        tested:
          "To check by hand: add a shop named “=1+1”, export, and confirm the spreadsheet shows it as text.",
      },
      {
        threat: "Records are deleted by mistake",
        control:
          "Shops are archived before deletion, and deleting an account requires typing its email.",
        check: "review",
        tested:
          "To check by hand: try to delete a shop and an account and confirm each step appears.",
      },
      {
        threat: "Someone hides what they did",
        control:
          "Important actions are written to an audit log that the app does not edit or delete.",
        check: "partial",
        tested:
          "Editing or deleting a single entry is refused. Bulk database operations are not blocked.",
      },
      {
        threat: "Data is read while travelling over the network",
        control:
          "The live site uses HTTPS and tells browsers to keep using it.",
        check: "partial",
        tested:
          "The HTTPS header is tested. Check the padlock and certificate on the live site by hand.",
      },
    ],
  },
];

const GAPS = [
  "No outside penetration test or dependency vulnerability scan has been recorded here.",
  "Uploaded files are not scanned for malware.",
  "Staff sign in with a password only unless the Security page requires a code.",
  "Forgot password reveals whether an email has an account. This was a usability choice.",
  "Sign-in could still hint at it through timing: locking a real account takes longer because an email is sent.",
  "The sign-in code screen counts down 60 seconds, but a code stays valid for the time set on the Security page (10 minutes by default).",
  "The browser security headers cover the API; the web pages themselves don't set a content security policy.",
  "The local and live systems share one database, so testing can change real records.",
];

export function SecurityDocument() {
  const entries = SECTIONS.flatMap((s) => s.entries);
  const count = (check: Check) =>
    entries.filter((e) => e.check === check).length;

  return (
    <div className="flex w-full flex-col gap-4 p-4">
      <div className="space-y-2">
        <DashboardLink
          href="/security"
          className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
        >
          <ChevronLeft className="size-4" />
          Security Control
        </DashboardLink>
        <h1 className="text-2xl font-semibold">Security Document</h1>
        <p className="text-muted-foreground">
          Hair2Harvest threats, the controls that handle them, and how each was
          checked.
        </p>
      </div>

      <section className="rounded-xl border bg-card p-4 text-sm">
        <h2 className="font-semibold">How testing was done</h2>
        <p className="mt-1 text-muted-foreground">
          Automated tests are in <code>backend/test/security.test.js</code> and
          run with <code>npm test</code> in the backend folder. They use made-up
          data, with the database, email and SMS switched off. Last run{" "}
          {LAST_RUN}: all 23 tests passed. They check the code, not the live
          deployment.
        </p>
        <p className="mt-2 text-muted-foreground">
          Of {entries.length} threats: {count("automated")} fully covered by
          tests, {count("partial")} partly, {count("review")} not yet tested.
        </p>
      </section>

      {SECTIONS.map((section) => (
        <section key={section.title} className="rounded-xl border bg-card p-4">
          <h2 className="text-lg font-semibold">{section.title}</h2>
          <div className="divide-y">
            {section.entries.map((e) => (
              <article
                key={e.threat}
                className="grid gap-2 py-3 text-sm lg:grid-cols-3 lg:gap-6"
              >
                <div>
                  <h3 className="font-medium">{e.threat}</h3>
                  <span
                    className={cn(
                      "mt-1 inline-flex rounded-full px-2 py-0.5 text-xs font-medium",
                      CHECK_TONES[e.check],
                    )}
                  >
                    {CHECK_LABELS[e.check]}
                  </span>
                </div>
                <p>
                  <span className="block text-xs font-medium text-muted-foreground">
                    Control
                  </span>
                  {e.control}
                </p>
                <p>
                  <span className="block text-xs font-medium text-muted-foreground">
                    How it was tested
                  </span>
                  {e.tested}
                </p>
              </article>
            ))}
          </div>
        </section>
      ))}

      <section className="rounded-xl border bg-card p-4">
        <h2 className="text-lg font-semibold">Known gaps</h2>
        <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-muted-foreground">
          {GAPS.map((gap) => (
            <li key={gap}>{gap}</li>
          ))}
        </ul>
      </section>
    </div>
  );
}
