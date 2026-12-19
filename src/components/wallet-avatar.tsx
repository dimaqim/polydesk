import Image from "next/image";

/** Local Microsoft Fluent 3D PNGs; attribution lives beside the assets. */
export const walletAvatars = [
  "robot",
  "alien",
  "fox",
  "tiger-face",
  "unicorn",
  "dragon-face",
  "panda",
  "koala",
  "lion",
  "monkey-face",
  "cat-face",
  "dog-face",
  "raccoon",
  "wolf",
  "bear",
  "hamster",
  "rabbit-face",
  "penguin",
  "owl",
  "octopus",
  "spouting-whale",
  "shark",
  "turtle",
  "butterfly",
  "lady-beetle",
  "hedgehog",
  "t-rex",
  "sauropod",
  "parrot",
  "peacock",
  "rocket",
  "flying-saucer",
  "satellite",
  "racing-car",
  "motorcycle",
  "helicopter",
  "sailboat",
  "crown",
  "gem-stone",
  "video-game",
  "joystick",
  "headphone",
  "camera",
  "crystal-ball",
  "compass",
  "fire",
  "glowing-star",
  "basketball",
  "soccer-ball",
  "four-leaf-clover",
] as const;

/** The wallet ID, rather than its editable name, keeps the avatar stable. */
export function walletAvatarIndex(identity: string) {
  let value = 0;
  for (const char of identity.toLowerCase())
    value = (Math.imul(value, 31) + char.charCodeAt(0)) >>> 0;
  return value % walletAvatars.length;
}
export function WalletAvatar({ identity }: { identity: string }) {
  const avatar = walletAvatars[walletAvatarIndex(identity)];
  return (
    <Image
      className="wallet-avatar-image"
      src={`/wallet-avatars/${avatar}.png`}
      alt=""
      aria-hidden="true"
      width={36}
      height={36}
      unoptimized
      draggable={false}
    />
  );
}
