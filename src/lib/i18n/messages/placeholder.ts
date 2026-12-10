import { defineMessages } from '../define';

/** The page that stands in for a tab the browser would not open. */
export default defineMessages({
  en: {
    fileAccess:
      'Tab-Bat is not allowed to open local files. The tab stays saved in Tab-Bat. To allow access:',
    fileFirefox:
      'Firefox does not let extensions open local files. The tab stays saved in Tab-Bat. Copy the address and open it yourself.',
    refused: 'The browser refused to open this address. The tab stays saved in Tab-Bat.',
    openSettings: 'Open the extension details of Tab-Bat',
    allowFileAccess: 'Turn on “Allow access to file URLs”.',
    reopen: 'Close this page and open the tab again in Tab-Bat.',
    retry: 'Try again',
    unsafe:
      'Tab-Bat does not open this kind of address by itself. Such an address can run code or show content that the address itself makes up, and it may come from someone else (a shared list, a file). The tab stays saved in Tab-Bat.',
    browserPage:
      'Tab-Bat opens only a few of the browser’s own pages by itself. Some of them act as soon as they open (quitting or resetting the browser, for example), and the address may come from someone else (a shared list, a file). The tab stays saved in Tab-Bat.',
    openAnyway: 'Open anyway',
    copy: 'Copy address',
    failedAgain: 'That didn’t work either.',
  },
  de: {
    fileAccess:
      'Tab-Bat darf lokale Dateien nicht öffnen. Der Tab bleibt in Tab-Bat gespeichert. So erlaubst du den Zugriff:',
    fileFirefox:
      'Firefox lässt Erweiterungen keine lokalen Dateien öffnen. Der Tab bleibt in Tab-Bat gespeichert. Kopiere die Adresse und öffne sie selbst.',
    refused:
      'Der Browser hat sich geweigert, diese Adresse zu öffnen. Der Tab bleibt in Tab-Bat gespeichert.',
    openSettings: 'Erweiterungsdetails von Tab-Bat öffnen',
    allowFileAccess: '„Zugriff auf Datei-URLs zulassen“ einschalten.',
    reopen: 'Diese Seite schließen und den Tab in Tab-Bat erneut öffnen.',
    retry: 'Erneut versuchen',
    unsafe:
      'Diese Art Adresse öffnet Tab-Bat nicht von selbst. Sie kann Code ausführen oder Inhalte zeigen, die in der Adresse selbst stecken, und sie kann von jemand anderem stammen (geteilte Liste, Datei). Der Tab bleibt in Tab-Bat gespeichert.',
    browserPage:
      'Von den eigenen Seiten des Browsers öffnet Tab-Bat nur wenige von selbst. Manche davon handeln, sobald sie sich öffnen (etwa den Browser beenden oder zurücksetzen), und die Adresse kann von jemand anderem stammen (geteilte Liste, Datei). Der Tab bleibt in Tab-Bat gespeichert.',
    openAnyway: 'Trotzdem öffnen',
    copy: 'Adresse kopieren',
    failedAgain: 'Das hat wieder nicht geklappt.',
  },
});
