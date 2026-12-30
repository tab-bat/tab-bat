import { defineMessages } from '../define';

/** What went wrong, said so that the next step is clear; see `lib/errors.ts`. */
export default defineMessages({
  en: {
    unreachable:
      'The server or storage location does not answer. Check the address and your connection, and try again.',
    timeout:
      'The answer took too long. Try again in a moment. If it keeps happening, check the connection.',
    login: 'The login was refused (user name, password or token). Check them and connect again.',
    notFound: 'The address was not found. Check it (path and folder included).',
    tooLarge:
      'Too much at once for the server. Try again. If it keeps happening, ask whoever runs the server.',
    serverVersion:
      'The Tab-Bat server speaks a protocol this Tab-Bat does not know. Update Tab-Bat or the server, whichever is older.',
    full: 'The server or storage location is full. Make room there, then try again.',
    server:
      'The server had a problem. Try again later. If it keeps happening, ask whoever runs the server.',
    noPlace: 'No storage location is set up yet. Set one up under “Storage location”.',
    notAnInvite: 'That is neither an invitation (TBL-…) nor a key (TBK-…). Check what you pasted.',
    gone: 'That request is no longer there. It may have been answered or cancelled elsewhere.',
    noKey: 'The key of this list is not on this device. Enter it under “Join a private list”.',
    newer: 'A newer Tab-Bat wrote this. Update Tab-Bat on this device.',
    needsKey: 'This is encrypted. Enter the key first.',
    wrongKey: 'The key does not fit. Check that it is the key of this storage location or list.',
    damaged:
      'The data is damaged and could not be read. Try again later. If it keeps happening, save the diagnostic log (⋯ menu) and report it.',
    listingIncomplete:
      'The storage location did not send a complete list of its files. Check its address and try again later. If it keeps happening, ask whoever runs the server.',
    listingTooLarge:
      'One folder in the storage location holds too many files for Tab-Bat to read. Set up a new, empty folder as storage location on all your devices. Your lists stay on the devices. There, remove devices you no longer use under “Other devices”, so that files do not pile up again.',
    oldFormat:
      'An older Tab-Bat wrote this in a form that is no longer read. A device with a current Tab-Bat writes it anew. If the problem stays, save the diagnostic log (⋯ menu) and report it.',
    joinOlder:
      'The other device runs a Tab-Bat older than 0.48.12, which can no longer join or let other devices join. Update Tab-Bat there, then start again.',
    placesLeft:
      'Another storage location is still set up and needs the key. Forget that one too, or keep the key.',
    unexpected: (detail: string) =>
      `Something unexpected went wrong (${detail}). If it happens again, save the diagnostic log (menu ⋯) and send it along.`,
  },
  de: {
    unreachable:
      'Server oder Speicherort antwortet nicht. Prüfe Adresse und Verbindung und versuche es noch einmal.',
    timeout:
      'Die Antwort hat zu lange gedauert. Versuche es gleich noch einmal. Bleibt es so, prüfe die Verbindung.',
    login:
      'Die Anmeldung wurde abgelehnt (Benutzername, Passwort oder Token). Prüfe sie und verbinde erneut.',
    notFound: 'Die Adresse wurde nicht gefunden. Prüfe sie (auch Pfad und Ordner).',
    tooLarge:
      'Zu viel auf einmal für den Server. Versuche es noch einmal. Bleibt es so, frag, wer ihn betreibt.',
    serverVersion:
      'Der Tab-Bat-Server spricht ein Protokoll, das dieses Tab-Bat nicht kennt. Aktualisiere Tab-Bat oder den Server, je nachdem, was älter ist.',
    full: 'Server oder Speicherort ist voll. Schaffe dort Platz und versuche es dann noch einmal.',
    server:
      'Der Server hatte ein Problem. Versuche es später noch einmal. Bleibt es so, frag, wer ihn betreibt.',
    noPlace: 'Noch kein Speicherort eingerichtet. Richte einen unter „Speicherort“ ein.',
    notAnInvite:
      'Das ist keine Einladung (TBL-…) und kein Schlüssel (TBK-…). Prüf, was du eingefügt hast.',
    gone: 'Diese Anfrage gibt es nicht mehr. Vielleicht wurde sie anderswo beantwortet oder abgebrochen.',
    noKey:
      'Der Schlüssel dieser Liste ist nicht auf diesem Gerät. Gib ihn unter „Einer privaten Liste beitreten“ ein.',
    newer: 'Das hat ein neueres Tab-Bat geschrieben. Aktualisiere Tab-Bat auf diesem Gerät.',
    needsKey: 'Das ist verschlüsselt. Gib zuerst den Schlüssel ein.',
    wrongKey:
      'Der Schlüssel passt nicht. Prüfe, ob es der Schlüssel dieses Speicherorts oder dieser Liste ist.',
    damaged:
      'Die Daten sind beschädigt und ließen sich nicht lesen. Versuch es später noch einmal. Bleibt es so, speichere das Diagnose-Protokoll (Menü ⋯) und melde es.',
    listingIncomplete:
      'Der Speicherort hat keine vollständige Liste seiner Dateien geschickt. Prüfe seine Adresse und versuche es später noch einmal. Bleibt es so, frag, wer den Server betreibt.',
    listingTooLarge:
      'In einem Ordner des Speicherorts liegen zu viele Dateien, Tab-Bat kann ihn nicht lesen. Richte auf allen deinen Geräten einen neuen, leeren Ordner als Speicherort ein. Deine Listen bleiben auf den Geräten. Entferne dort unter „Andere Geräte“ die Geräte, die du nicht mehr benutzt, damit sich nicht wieder so viele Dateien ansammeln.',
    oldFormat:
      'Das hat ein älteres Tab-Bat in einer Form geschrieben, die nicht mehr gelesen wird. Ein Gerät mit aktuellem Tab-Bat schreibt es neu. Bleibt es so, speichere das Diagnose-Protokoll (Menü ⋯) und melde es.',
    joinOlder:
      'Auf dem anderen Gerät läuft ein Tab-Bat älter als 0.48.12, das nicht mehr beitreten und auch keine anderen Geräte mehr beitreten lassen kann. Aktualisiere Tab-Bat dort und fang dann noch einmal an.',
    placesLeft:
      'Ein weiterer Speicherort ist noch eingerichtet und braucht den Schlüssel. Vergiss auch diesen Speicherort oder behalte den Schlüssel.',
    unexpected: (detail: string) =>
      `Unerwarteter Fehler (${detail}). Tritt er wieder auf, speichere das Diagnose-Protokoll (Menü ⋯) und schick es mit.`,
  },
});
