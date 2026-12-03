// content/archibaldLogic.js
// Core business logic for Archibald archiving (shared between background script and Archibald tab)

function archibaldLog(...args) {
  console.log("[Archibald]", ...args);
}

// Decodes RFC 3501 modified UTF-7 and percent-encoded folder names (used in IMAP URLs)
function decodeImapUtf7(str) {
  if (!str || typeof str !== "string") return "";
  try {
    str = decodeURIComponent(str);
  } catch (_) {
    str = str.replace(/%20/g, " ");
  }

  return str.replace(/&([^-]*)-/g, (match, b64) => {
    if (b64 === "") return "&";
    try {
      let base64 = b64.replace(/,/g, "/");
      while (base64.length % 4 !== 0) {
        base64 += "=";
      }
      const binary = atob(base64);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) {
        bytes[i] = binary.charCodeAt(i);
      }
      return new TextDecoder("utf-16be").decode(bytes);
    } catch (_) {
      return match;
    }
  });
}

// Folder names accents are encoded in modified IMAP UTF-7 or percent-encoding, decode them...
function decodeLegacyFolderName(str) {
  if (!str || typeof str !== "string") return "";
  str = decodeImapUtf7(str);

  const legacyMap = {
    '%20': ' ',
    '&AMk-': 'É',
    '&AOk-': 'é',
    '&AOa-': 'à',
    '&AOb-': 'á',
    '&AOc-': 'ç',
    '&AOd-': 'è',
    '&AOe-': 'é',
    '&AOf-': 'ê',
    '&AOg-': 'ë',
    '&AOh-': 'î',
    '&AOi-': 'ï',
    '&AOj-': 'ô',
    '&AOl-': 'ù',
    '&AOm-': 'û',
    '&AOn-': 'ü',
    '&AOo-': 'ÿ',
    '&AOp-': 'œ',
    '&AOq-': 'æ',
    '&AOr-': 'ß',
    '&AOA-': 'À',
    '&AOB-': 'Á',
    '&AOC-': 'Ç',
    '&AOD-': 'È',
    '&AOE-': 'É',
    '&AOF-': 'Ê',
    '&AOG-': 'Ë',
    '&AOH-': 'Î',
    '&AOI-': 'Ï',
    '&AOJ-': 'Ô',
    '&AOK-': 'É',
    '&AOL-': 'Ù',
    '&AOM-': 'Û',
    '&AON-': 'Ü',
    '&AOO-': 'Ÿ',
    '&AOP-': 'Œ',
    '&AOQ-': 'Æ'
  };

  for (const [key, val] of Object.entries(legacyMap)) {
    if (str.includes(key)) {
      str = str.split(key).join(val);
    }
  }

  return str;
}

function sanitizeFolderName(name) {
  if (!name || typeof name !== "string") return "";
  if (name.includes("/")) {
    name = name.split(" - ")[0].replaceAll("/", ".");
  }
  return name;
}

const ENGLISH_TO_FRENCH_FOLDER_NAMES = {
  "inbox": "Courrier entrant",
  "drafts": "Brouillons",
  "draft": "Brouillons",
  "sent": "Envoyés",
  "sent items": "Envoyés",
  "sent messages": "Envoyés",
  "trash": "Corbeille",
  "deleted": "Corbeille",
  "deleted items": "Corbeille",
  "deleted messages": "Corbeille",
  "templates": "Modèles",
  "template": "Modèles",
  "junk": "Indésirables",
  "junk e-mail": "Indésirables",
  "spam": "Indésirables",
  "archives": "Archives",
  "archive": "Archives",
  "outbox": "Messages en attente",
  "unsent messages": "Messages en attente"
};

function getFrenchFolderName(name) {
  if (!name || typeof name !== "string") return "";
  const decoded = decodeLegacyFolderName(name);
  const lower = decoded.trim().toLowerCase();
  if (Object.prototype.hasOwnProperty.call(ENGLISH_TO_FRENCH_FOLDER_NAMES, lower)) {
    return ENGLISH_TO_FRENCH_FOLDER_NAMES[lower];
  }
  return decoded;
}

function translateFolderPathToFrench(rawPath, leafFolderName = null) {
  if (!rawPath || typeof rawPath !== "string") return "";
  const parts = rawPath.split("/");
  const translatedParts = parts.map((part, idx) => {
    if (!part) return "";
    if (leafFolderName && idx === parts.length - 1) {
      return getFrenchFolderName(leafFolderName);
    }
    return getFrenchFolderName(part);
  });
  return translatedParts.join("/");
}

function isBoitePartageeSegment(segment) {
  if (!segment || typeof segment !== "string") return false;
  return decodeLegacyFolderName(segment).trim().toLowerCase() === "boite partagée";
}

function isEntrantBalpFolder(folder) {
  if (!folder || !folder.path) return false;
  const parts = decodeLegacyFolderName(folder.path).split("/").filter(Boolean);
  return parts.length === 2 && isBoitePartageeSegment(parts[0]);
}

function isAccountBalp(account, rootFolders) {
  return Boolean(
    account?.identities?.some(id => id?.email?.includes(".-.")) ||
    (Array.isArray(rootFolders) && rootFolders.some(f => isBoitePartageeSegment(f.name)))
  );
}

// Converts a raw IMAP folder path into the simplified French local archive relative path.
// For BALP accounts:
//   /Boite partagée/<uid_balp>           -> /Courrier entrant
//   /Boite partagée/<uid_balp>/Sub/Leaf  -> /Sub/Leaf
function getTargetLocalRelativePath(rawPath, leafFolderName = null) {
  if (!rawPath || typeof rawPath !== "string") return "";
  const parts = rawPath.split("/").filter(Boolean);
  if (parts.length >= 2 && isBoitePartageeSegment(parts[0])) {
    if (parts.length === 2) {
      return "/Courrier entrant";
    }
    const subParts = parts.slice(2).map((part, idx, arr) => {
      if (leafFolderName && idx === arr.length - 1) {
        return getFrenchFolderName(leafFolderName);
      }
      return getFrenchFolderName(part);
    });
    return "/" + subParts.join("/");
  }
  return translateFolderPathToFrench(rawPath, leafFolderName);
}

function parsePairs(str) {
  return (str || "").split("|").filter(Boolean).map(entry => {
    const [id, ...rest] = entry.split(",");
    return [id, rest.join(",")];
  });
}

function upsertPair(str, id, path) {
  const pairs = parsePairs(str);
  let found = false;
  for (let i = 0; i < pairs.length; i++) {
    if (pairs[i][0] === id) {
      pairs[i][1] = path;
      found = true;
      break;
    }
  }
  if (!found) pairs.push([id, path]);
  return pairs.map(([i, p]) => `${i},${p}`).join("|");
}

function findPath(str, id) {
  for (const [i, p] of parsePairs(str)) {
    if (i === id) return p;
  }
  return "";
}

function toBool(str, fallback = false) {
  if (str === "" || str == null) return fallback;
  const s = String(str).toLowerCase().trim();
  return s === "1" || s === "true" || s === "yes" || s === "on";
}

function boolToToken(b) {
  return b ? "1" : "0";
}

async function getLocalAccountByName(name) {
  const accounts = await browser.accounts.list();
  const localAccounts = accounts.filter(acct => acct.type === "local");
  for (const account of localAccounts) {
    if (account.name === name) {
      archibaldLog("Found matching local account: " + account.name);
      return account;
    }
  }
  return null;
}

async function getDefaultLocalAccount() {
  try {
    const accounts = await browser.accounts.list();
    const localAccounts = accounts.filter(acct => acct.type === "local");
    for (const account of localAccounts) {
      if (account.name === "Dossiers locaux") {
        archibaldLog("Returning default localAccount: " + account.name);
        return account;
      }
    }
    archibaldLog("No default local account found.");
    return null;
  } catch (ex) {
    archibaldLog("Error in getDefaultLocalAccount: " + ex.message);
    return null;
  }
}

async function getAccountCustomLocalFolderConfig(accountId) {
  const { useCustomLocalFolderByAccount, useCustomLocalFolder, localFolderPaths } = await browser.storage.local.get([
    "useCustomLocalFolderByAccount",
    "useCustomLocalFolder",
    "localFolderPaths"
  ]);

  const perAccountFlagToken = findPath(useCustomLocalFolderByAccount || "", accountId);
  let useCustom = toBool(perAccountFlagToken, null);
  if (useCustom === null) {
    useCustom = toBool(useCustomLocalFolder, false);
  }

  const customPath = findPath(localFolderPaths || "", accountId) || "";

  return { useCustom, customPath };
}

async function getAccountLocalAccount(originalAccount, forceCreation) {
  try {
    const localAccountName = "Local - " + originalAccount.name;

    let useCustomLocalFolder = null;
    let customPath = null;

    if (typeof document !== "undefined") {
      const dropdown = document.getElementById("mailboxDropdown");
      if (dropdown && dropdown.selectedIndex >= 0) {
        try {
          const selectedOption = dropdown.options[dropdown.selectedIndex];
          const selectedAccountId = JSON.parse(selectedOption.value).accountId;
          if (selectedAccountId === originalAccount.id) {
            const cb = document.getElementById("useCustomLocalFolder");
            if (cb) useCustomLocalFolder = cb.checked;
            const pathInput = document.getElementById("localFolderPath");
            if (pathInput) customPath = pathInput.value;
          }
        } catch (_) {}
      }
    }

    if (useCustomLocalFolder === null) {
      const config = await getAccountCustomLocalFolderConfig(originalAccount.id);
      useCustomLocalFolder = config.useCustom;
      customPath = config.customPath;
    }

    if (!useCustomLocalFolder) {
      archibaldLog("Getting default local account for " + originalAccount.name);
      return await getDefaultLocalAccount();
    } else {
      archibaldLog("Searching local account for: " + originalAccount.name);
      let localAccount = await getLocalAccountByName(localAccountName);
      if (localAccount) return localAccount;

      archibaldLog("No local account found for: " + originalAccount.name);
      if (forceCreation) {
        const path = (customPath || "").trim();
        if (!path) {
          archibaldLog("Custom local folder path is empty for " + originalAccount.name + ", falling back to default local account.");
          if (typeof document !== "undefined") {
            const cb = document.getElementById("useCustomLocalFolder");
            if (cb && cb.checked) {
              cb.checked = false;
              if (typeof useCustomLocalFolderChanged === "function") {
                useCustomLocalFolderChanged();
              }
            }
          }
          return await getDefaultLocalAccount();
        }
        archibaldLog("Creating custom local account for: " + originalAccount.name);
        const newLocalAccountName = await browser.archibaldApi.createCustomLocalFolder(originalAccount.id, path);
        archibaldLog("Created local account: " + newLocalAccountName);

        localAccount = await getLocalAccountByName(localAccountName);
        if (localAccount) return localAccount;
      }
      return null;
    }
  } catch (ex) {
    archibaldLog("Error in getAccountLocalAccount: " + (ex?.message || ex));
    if (typeof alert === "function" && typeof document !== "undefined") {
      alert(ex.message || ex);
    }
    throw ex;
  }
}

function isFolderInStoredList(folder, storedList) {
  const decodedFolderPath = decodeLegacyFolderName(folder.path);
  const decodedFolderName = decodeLegacyFolderName(folder.name);
  const frenchFolderName = getFrenchFolderName(folder.name);
  const frenchFolderPath = translateFolderPathToFrench(folder.path, folder.name);
  const targetRelPath = getTargetLocalRelativePath(folder.path, folder.name);

  return storedList.some(f =>
    f.name === folder.name ||
    decodeLegacyFolderName(f.name) === decodedFolderName ||
    getFrenchFolderName(f.name) === frenchFolderName ||
    sanitizeFolderName(f.name) === sanitizeFolderName(folder.name) ||
    sanitizeFolderName(getFrenchFolderName(f.name)) === sanitizeFolderName(frenchFolderName) ||
    f.path === folder.path ||
    decodeLegacyFolderName(f.path) === decodedFolderPath ||
    translateFolderPathToFrench(f.path, f.name) === frenchFolderPath ||
    getTargetLocalRelativePath(f.path, f.name) === targetRelPath
  );
}

async function hasCheckedDescendants(currentFolder, storedList) {
  const subFolders = await browser.folders.getSubFolders(currentFolder.id);
  for (const sub of subFolders) {
    if (isFolderInStoredList(sub, storedList)) {
      return true;
    }
    if (await hasCheckedDescendants(sub, storedList)) {
      return true;
    }
  }
  return false;
}

async function createLocalFolder(folder, localAccountId, parentPath, storedFolders) {
  const storedList = storedFolders || [];
  const decodedFolderName = decodeLegacyFolderName(folder.name);
  const frenchFolderName = getFrenchFolderName(folder.name);

  const isFolderChecked = isFolderInStoredList(folder, storedList);
  const needsToBeCreated = isFolderChecked || await hasCheckedDescendants(folder, storedList);

  if (needsToBeCreated) {
    const sanitizedFolderName = sanitizeFolderName(frenchFolderName || decodedFolderName || folder.name);
    await browser.archibaldApi.createArchiveLocalFolder(localAccountId, sanitizedFolderName, parentPath);
    const newParentPath = parentPath + sanitizedFolderName + "/";
    const subFolders = await browser.folders.getSubFolders(folder.id);
    for (const sub of subFolders) {
      await createLocalFolder(sub, localAccountId, newParentPath, storedFolders);
    }
  }
}

async function createAccountLocalFolders(account, localAccount, pendingFolders) {
  let storedData = null;
  if (!pendingFolders) {
    storedData = await browser.storage.local.get(account.id);
  }

  if (!account) {
    archibaldLog(`No account found for id ${account.id}`);
    return;
  }

  const storedList = pendingFolders ? pendingFolders : (storedData?.[account.id] || []);
  const accountFolderName = sanitizeFolderName(account.name);
  await browser.archibaldApi.createArchiveLocalFolder(localAccount.id, accountFolderName, "");
  const parentPath = accountFolderName + "/";

  const folders = await browser.folders.getSubFolders(account.id);
  const isBalp = isAccountBalp(account, folders);
  const hasExactBoitePartagee = folders.some(f => f.name === "Boite partagée");
  const hasLegacyBoitePartageeArchive = isBalp
    ? Boolean(await getLocalFolder(account, `Archives/${accountFolderName}/Boite partagée`))
    : false;
  const blacklist = ["Archives", "Indésirables"];

  for (const folder of folders) {
    const decodedName = decodeLegacyFolderName(folder.name);
    const frenchName = getFrenchFolderName(folder.name);
    if (
      blacklist.includes(folder.name) ||
      blacklist.includes(decodedName) ||
      blacklist.includes(frenchName)
    ) {
      continue;
    }

    if (hasExactBoitePartagee && isBoitePartageeSegment(folder.name) && folder.name !== "Boite partagée") {
      continue;
    }

    // Pour une BALP sans archive héritée sous "Boite partagée", on reproduit l'arborescence simplifiée :
    // - Ignorer le conteneur "Boite partagée" et le "/INBOX" racine inutilisé
    // - Créer le dossier entrant BALP en tant que "Courrier entrant" à la racine du compte
    // - Remonter ses sous-dossiers directement à la racine du compte
    if (isBalp && !hasLegacyBoitePartageeArchive) {
      if (folder.path === "/INBOX" || frenchName === "Courrier entrant") {
        const inboxSubs = await browser.folders.getSubFolders(folder.id);
        for (const sub of inboxSubs) {
          await createLocalFolder(sub, localAccount.id, parentPath, storedList);
        }
        continue;
      }

      if (isBoitePartageeSegment(folder.name)) {
        const bpSubs = await browser.folders.getSubFolders(folder.id);
        for (const entrantFolder of bpSubs) {
          if (isFolderInStoredList(entrantFolder, storedList)) {
            await browser.archibaldApi.createArchiveLocalFolder(localAccount.id, "Courrier entrant", parentPath);
          }
          const entrantSubs = await browser.folders.getSubFolders(entrantFolder.id);
          for (const sub of entrantSubs) {
            const subDecoded = decodeLegacyFolderName(sub.name);
            const subFrench = getFrenchFolderName(sub.name);
            if (
              !blacklist.includes(sub.name) &&
              !blacklist.includes(subDecoded) &&
              !blacklist.includes(subFrench)
            ) {
              await createLocalFolder(sub, localAccount.id, parentPath, storedList);
            }
          }
        }
        continue;
      }
    }

    await createLocalFolder(folder, localAccount.id, parentPath, storedList);
  }
}

async function getLocalFolder(originalAccount, targetPath) {
  let localAccount = await getAccountLocalAccount(originalAccount, true);

  if (!localAccount) {
    archibaldLog("Local account not found.");
    return null;
  }
  const localAccountRootFolders = await browser.folders.getSubFolders(localAccount.id);

  const nameParts = targetPath.split("/").filter(Boolean);
  for (const rootFolder of localAccountRootFolders) {
    if (rootFolder.name === "Archives") {
      archibaldLog("Starting folder search recurrence inside Archives local folder for " + decodeLegacyFolderName(targetPath));
      const result = await findFolderByParts(rootFolder, nameParts.slice(1));
      if (result) return result;
    }
  }

  return null;

  async function findFolderByParts(currentFolder, remainingParts) {
    if (remainingParts.length === 0) {
      archibaldLog("Search finished, returning folder " + currentFolder.name);
      return currentFolder;
    }
    const subFolders = await browser.folders.getSubFolders(currentFolder.id);
    const nextPart = remainingParts[0];

    const decodedNextPart = decodeLegacyFolderName(nextPart);
    const frenchNextPart = getFrenchFolderName(nextPart);
    const sanitizedNextPart = sanitizeFolderName(nextPart);
    const sanitizedFrenchNextPart = sanitizeFolderName(frenchNextPart);

    // 1. Priorité à la correspondance exacte ou française (ex: "Brouillons", "Envoyés", "Éléments envoyés")
    let nextFolder = subFolders.find(f => {
      const fDecoded = decodeLegacyFolderName(f.name);
      return (
        f.name === nextPart ||
        f.name === decodedNextPart ||
        f.name === frenchNextPart ||
        f.name === sanitizedNextPart ||
        f.name === sanitizedFrenchNextPart ||
        f.name === decodeLegacyFolderName(sanitizedNextPart) ||
        fDecoded === decodedNextPart ||
        fDecoded === frenchNextPart ||
        fDecoded === nextPart
      );
    });

    // 2. Équivalence "Envoyés" <-> "Éléments envoyés" ou dossier existant dont la traduction française correspond
    if (!nextFolder) {
      nextFolder = subFolders.find(f => {
        const fDecoded = decodeLegacyFolderName(f.name);
        const fFrench = getFrenchFolderName(f.name);
        return (
          fFrench === frenchNextPart ||
          (frenchNextPart === "Envoyés" && fDecoded === "Éléments envoyés") ||
          (frenchNextPart === "Éléments envoyés" && fDecoded === "Envoyés")
        );
      });
    }

    if (!nextFolder) return null;

    return await findFolderByParts(nextFolder, remainingParts.slice(1));
  }
}

async function resolveTargetArchiveFolder(account, rawPath, leafFolderName = null) {
  const accountFolderName = sanitizeFolderName(account.name);
  const simplifiedRelPath = getTargetLocalRelativePath(rawPath, leafFolderName);
  const legacyRelPath = translateFolderPathToFrench(rawPath, leafFolderName);

  const simplifiedFullPath = `Archives/${accountFolderName}${simplifiedRelPath}`;
  const legacyFullPath = `Archives/${accountFolderName}${legacyRelPath}`;

  let targetFolder = await getLocalFolder(account, simplifiedFullPath);
  if (targetFolder) {
    return { targetFolder, localFolderPath: simplifiedFullPath };
  }

  if (legacyFullPath !== simplifiedFullPath) {
    targetFolder = await getLocalFolder(account, legacyFullPath);
    if (targetFolder) {
      return { targetFolder, localFolderPath: legacyFullPath };
    }
  }

  return { targetFolder: null, localFolderPath: simplifiedFullPath };
}

async function setDefaultFoldersForAccount(accountId) {
  const account = await browser.accounts.get(accountId);
  archibaldLog("Setting default folders for account: " + accountId);
  const folders = await browser.folders.getSubFolders(accountId);
  const isBalp =
    account?.identities?.some(id => id?.email?.includes(".-.")) ||
    folders.some(f => decodeLegacyFolderName(f.name) === "Boite partagée");
  const hasExactBoitePartagee = folders.some(f => f.name === "Boite partagée");

  const selectedFolders = [];
  for (const folder of folders) {
    const decodedRootName = decodeLegacyFolderName(folder.name);
    if (hasExactBoitePartagee && decodedRootName === "Boite partagée" && folder.name !== "Boite partagée") {
      continue;
    }
    if (isBalp && (folder.path === "/INBOX" || getFrenchFolderName(folder.name) === "Courrier entrant")) {
      const subs = await browser.folders.getSubFolders(folder.id);
      for (const sub of subs) {
        await collect(sub);
      }
      continue;
    }
    await collect(folder);
  }

  async function collect(folder) {
    const blacklist = ["Archives", "Indésirables"];
    const greylist = ["Corbeille", "Brouillons", "Modèles", "Éléments envoyés", "Envoyés"];
    const decodedName = decodeLegacyFolderName(folder.name);
    const frenchName = getFrenchFolderName(folder.name);

    if (
      !blacklist.includes(folder.name) &&
      !blacklist.includes(decodedName) &&
      !blacklist.includes(frenchName) &&
      !greylist.includes(folder.name) &&
      !greylist.includes(decodedName) &&
      !greylist.includes(frenchName)
    ) {
      if (!isBoitePartageeSegment(decodedName)) {
        archibaldLog("Collecting default folder:", folder.name);

        selectedFolders.push({
          name: isEntrantBalpFolder(folder) ? "Courrier entrant" : (frenchName || folder.name),
          path: folder.path,
          id: folder.id,
          accountId: folder.accountId,
        });
      }

      const subFolders = await browser.folders.getSubFolders(folder.id);
      for (const sub of subFolders) {
        await collect(sub);
      }
    }
  }

  await browser.storage.local.set({ [accountId]: selectedFolders });
  archibaldLog("Saved default folders for account: " + accountId);
}

async function localyArchivePendingMessages(messages, account, currentPath) {
  if (!messages || messages.length === 0) return 0;

  archibaldLog("Archiving pending messages");
  const fallbackFolderName = currentPath ? currentPath.split("/").filter(Boolean).pop() : "Dossier";
  const sourceFolderName = getFrenchFolderName(messages[0]?.folderName) || getFrenchFolderName(fallbackFolderName);
  let archiveCount = 0;

  let { targetFolder, localFolderPath } = await resolveTargetArchiveFolder(account, currentPath, messages[0]?.folderName);
  if (!targetFolder) {
    archibaldLog(`Target local folder not found: ${localFolderPath}, creating it now...`);
    const localAccount = await getAccountLocalAccount(account, true);
    if (localAccount) {
      const parts = localFolderPath.split("/").filter(Boolean);
      let parentPath = "";
      for (let i = 1; i < parts.length; i++) {
        const partName = sanitizeFolderName(getFrenchFolderName(parts[i]) || parts[i]);
        await browser.archibaldApi.createArchiveLocalFolder(localAccount.id, partName, parentPath);
        parentPath += partName + "/";
      }
      targetFolder = await getLocalFolder(account, localFolderPath);
    }
  }

  if (!targetFolder) {
    archibaldLog(`Target local folder not found: ${localFolderPath}`);
    return 0;
  }

  for (const msg of messages) {
    let queryResult = await browser.messages.query({ headerMessageId: msg.messageId });
    if ((!queryResult.messages || queryResult.messages.length === 0) && msg.messageId) {
      const altId = msg.messageId.startsWith("<") && msg.messageId.endsWith(">")
        ? msg.messageId.slice(1, -1)
        : `<${msg.messageId}>`;
      queryResult = await browser.messages.query({ headerMessageId: altId });
    }

    if (queryResult.messages && queryResult.messages.length > 0) {
      let webExtMessageId = queryResult.messages[0].id;
      try {
        await browser.messages.move([webExtMessageId], targetFolder.id);
        archiveCount++;
      } catch (e) {
        console.error("Failed to list/move message:", e, "message:", e?.message, "stack:", e?.stack);
        archibaldLog("Failed to move message:", e?.message || String(e));
      }
    } else {
      console.warn("Could not find message for messageId", msg.messageId);
      archibaldLog(`Could not find message for messageId: ${msg.messageId}`);
    }
  }

  archibaldLog(`${archiveCount} pending messages archived from ${sourceFolderName}.`);
  return archiveCount;
}

// Main entry point for manual/pending archive requests
async function processArchiveMessages(messages) {
  if (!messages || messages.length === 0) return 0;

  const accounts = await browser.accounts.list();

  const messagesByAccount = new Map();
  for (const msg of messages) {
    const accId = msg.accountId || (accounts[0] ? accounts[0].id : null);
    if (!messagesByAccount.has(accId)) {
      messagesByAccount.set(accId, []);
    }
    messagesByAccount.get(accId).push(msg);
  }

  let totalArchived = 0;

  for (const [accountId, accMessages] of messagesByAccount.entries()) {
    const account = accounts.find(acc => acc.id === accountId);
    if (!account) {
      archibaldLog("Account not found: " + accountId);
      continue;
    }

    const messagesByFolder = new Map();
    for (const msg of accMessages) {
      const fUri = msg.folderURI || "";
      if (!messagesByFolder.has(fUri)) {
        messagesByFolder.set(fUri, []);
      }
      messagesByFolder.get(fUri).push(msg);
    }

    let storedFolders = await browser.storage.local.get(accountId);
    if (storedFolders[accountId] == undefined) {
      await setDefaultFoldersForAccount(accountId);
      storedFolders = await browser.storage.local.get(accountId);
    }
    const pendingFolders = storedFolders[accountId] || [];

    for (const [folderURI, folderMessages] of messagesByFolder.entries()) {
      let pendingMessageFolders = (folderURI && typeof folderURI === "string") ? folderURI.split("/").slice(3) : [];
      let currentPath = "";

      pendingMessageFolders.forEach((folderName, index) => {
        let decodedName = getFrenchFolderName(folderName);
        if (index === pendingMessageFolders.length - 1 && folderMessages[0]?.folderName) {
          decodedName = getFrenchFolderName(folderMessages[0].folderName);
        }
        currentPath += "/" + decodedName;
        let folder = {
          name: decodedName,
          path: currentPath,
          id: accountId + "://" + currentPath.slice(1),
          accountId: accountId
        };

        if (
          !pendingFolders.some(
            f =>
              f.name === folder.name ||
              getFrenchFolderName(f.name) === folder.name ||
              f.path === folder.path ||
              translateFolderPathToFrench(f.path, f.name) === folder.path
          )
        ) {
          pendingFolders.push(folder);
        }
      });

      const localAccount = await getAccountLocalAccount(account, true);
      if (!localAccount) {
        throw new Error("Compte local introuvable pour : " + account.name);
      }

      await createAccountLocalFolders(account, localAccount, pendingFolders);

      const count = await localyArchivePendingMessages(folderMessages, account, currentPath);
      totalArchived += count;
    }
  }

  return totalArchived;
}
