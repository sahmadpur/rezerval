import { DirectoryPage } from "@/components/directory/directory-page";
import { getOpenSlotsToday } from "@/lib/open-slots";

export default async function HomePage() {
  const openSlotsToday = await getOpenSlotsToday();
  return <DirectoryPage openSlotsToday={openSlotsToday} />;
}
