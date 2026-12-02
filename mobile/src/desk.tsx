// The desktop's own icons in iOS's own menus and bar buttons [phone-polish D44]: those take only images, so the
// desktop's icon files (app/ui/src/icons) are made into the app's asset catalog (ios/Brigadier/Images.xcassets/Desk).
import { Image, Label } from "@expo/ui/swift-ui";

/** A bar button's icon. */
export const barIcon = (name: string) => ({ type: "image" as const, source: { uri: `Desk/${name}` } });

/** A native menu item's or button's label: its title and the desktop's icon, or the title alone where the desktop has none. */
export const DeskLabel = ({ title, icon }: { title: string; icon?: string }) => <Label title={title} icon={icon ? <Image assetName={`Desk/${icon}`} /> : undefined} />;
