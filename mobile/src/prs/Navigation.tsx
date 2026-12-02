// The shared navigation shell mounts this once; the drawer and PR sheets only leave requests.
import { CommonActions, StackActions, useNavigation } from "@react-navigation/native";
import { useEffect, useSyncExternalStore } from "react";
import { HOME_DRAFT } from "../../../app/shared/session/draft";
import { macNow } from "../link";
import { openThread } from "../mac/mac";
import { prChat, prPage } from "./open";

export function PrNavigation() {
  const navigation = useNavigation();
  const page = useSyncExternalStore(prPage.subscribe, prPage.get);
  const chat = useSyncExternalStore(prChat.subscribe, prChat.get);
  useEffect(() => {
    if (!page) return;
    prPage.set(false);
    navigation.dispatch(StackActions.push("prs"));
  }, [page]);
  useEffect(() => {
    if (!chat) return;
    prChat.set(null);
    if (chat.id === HOME_DRAFT) navigation.dispatch(CommonActions.navigate({ name: "start", params: { name: "" } }));
    else {
      openThread(chat.id);
      navigation.dispatch(CommonActions.navigate({ name: "thread", params: { ...chat, mac: macNow() } }));
    }
  }, [chat]);
  return null;
}
