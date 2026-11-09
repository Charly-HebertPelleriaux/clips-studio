import type { Metadata } from "next";
import AccountGate from "@/components/auth/AccountGate";
import ClipsBoard from "@/components/clips/ClipsBoard";
import { PRODUCT } from "@/config/product";

export const metadata: Metadata = {
  title: `Clips — ${PRODUCT.name}`,
};

export default function ClipsPage() {
  return (
    <AccountGate route="/clips">
      <ClipsBoard />
    </AccountGate>
  );
}
