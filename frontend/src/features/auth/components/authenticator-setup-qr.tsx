import { QRCodeSVG } from "qrcode.react";
import type { AuthenticatorSetup } from "../auth-api";

type AuthenticatorSetupQrProps = {
  setup: AuthenticatorSetup;
};

export default function AuthenticatorSetupQr({
  setup,
}: AuthenticatorSetupQrProps) {
  return (
    <div className="mb-5 rounded-lg border border-[#E3DBBB] bg-[#F5FFDB] p-4 text-center">
      <p className="mb-3 text-[12px] font-medium text-[#41431B]">
        Scan this QR code with your authenticator app
      </p>
      <div className="mx-auto w-fit rounded-lg bg-white p-3">
        <QRCodeSVG
          value={setup.otpauthUrl}
          size={192}
          level="M"
          marginSize={2}
          title="Authenticator app setup QR code"
        />
      </div>
      <details className="mt-3 text-left">
        <summary className="cursor-pointer text-[12px] font-medium text-[#41431B]">
          Can’t scan? Use the setup key
        </summary>
        <code className="mt-2 block break-all text-sm tracking-wider text-[#41431B]">
          {setup.secret}
        </code>
      </details>
    </div>
  );
}
