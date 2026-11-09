import type { Metadata } from "next";
import AccountGate from "@/components/auth/AccountGate";
import Studio from "@/components/studio/Studio";
import { PRODUCT } from "@/config/product";

export const metadata: Metadata = {
  title: `Studio — ${PRODUCT.name}`,
};

export default function StudioPage() {
  return (
    <AccountGate route="/studio">
      <Studio />
    </AccountGate>
  );
}
