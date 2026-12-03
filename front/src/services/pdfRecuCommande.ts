import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { finDernierTableau } from './pdfTableau'
import { WHATSAPP_AFFICHAGE } from '@/config/contact';
import { quantiteEtUnite, type DemandeLibre, type LigneAchatLibre } from '@/config/vip';

export interface RecuData {
  commandeId: string;
  reference?: string; // Référence CMD-xxx fixée par le serveur (ancienne forme tirée de l'identifiant si elle manque)
  formule: string;
  date: string; // Date de la commande
  total: number; // Total payé, remise déduite
  clientNom: string;
  clientEmail: string;
  clientPhone?: string;
  clientQuartier?: string;
  clientAdresse?: string;
  // Achat libre VIP : une ligne par produit (prix VIP), puis les demandes libres (chiffrées ou retirées)
  lignes?: LigneAchatLibre[];
  demandesLibres?: DemandeLibre[];
  // Livraison et paiement
  dateLivraison?: string;
  modePaiement?: string;
  payeLe?: string; // Date du paiement, si elle est notée
  referencePaiement?: string; // Référence Mobile Money (vide pour les espèces)
  remise?: number; // Remise validée par l'admin, déjà déduite du total
  payee?: boolean; // false : paiement pas encore noté par l'équipe
}

// Les espaces insécables (séparateur de milliers à la française) ne passent pas dans la police du PDF
const sansInsecable = (texte: string) => texte.replace(/[  ]/g, ' ');
const fcfaPDF = (montant: number) => sansInsecable(`${montant.toLocaleString('fr-FR', { maximumFractionDigits: 2 })} FCFA`);

// Lignes du tableau d'un achat libre : produits au prix VIP, demandes libres chiffrées, demandes retirées sans montant
function lignesAchatLibre(data: RecuData): string[][] {
  const produits = (data.lignes ?? []).map(l => [l.nom, fcfaPDF(l.prixUnitaire), sansInsecable(quantiteEtUnite(l.quantite, l.unite)), fcfaPDF(l.total)]);
  const demandes = (data.demandesLibres ?? []).map(d => {
    const libelle = `Demande libre : ${d.designation}${d.quantite ? ` (${d.quantite})` : ''}`;
    if (d.retiree) return [`${libelle} - retirée`, '-', '-', '-'];
    return d.prix === null ? [libelle, 'à confirmer', '1', '-'] : [libelle, fcfaPDF(d.prix), '1', fcfaPDF(d.prix)];
  });
  return [...produits, ...demandes];
}

// Colonne « Informations commande » : libellé et valeur, lignes vides retirées
export function infosCommandeRecu(data: RecuData, reference: string, dateRecu: string): [string, string][] {
  const lignes: [string, string | undefined][] = [
    ['Réf. Commande :', reference],
    ['Date de commande :', data.date],
    ['Date de livraison :', data.dateLivraison],
    ['Date du reçu :', dateRecu],
    ['Mode de paiement :', data.modePaiement],
    ['Payé le :', data.payeLe],
    ['Réf. Mobile Money :', data.referencePaiement?.trim()],
  ];
  return lignes.filter((l): l is [string, string] => !!l[1]);
}

// Lignes du tableau : un pack au prix avant remise (la remise est retirée sous le tableau), sinon l'achat libre
export function lignesTableauRecu(data: RecuData): string[][] {
  if (data.lignes || data.demandesLibres) return lignesAchatLibre(data);
  const avantRemise = fcfaPDF(data.total + (data.remise ?? 0));
  return [[`Formule : ${data.formule}`, avantRemise, '1', avantRemise]];
}

// Récapitulatif sous le tableau : remise (tiret simple : la police du PDF n'a pas le signe moins), puis total
export function recapitulatifRecu(data: RecuData): [string, string][] {
  const remise = data.remise ?? 0;
  const total: [string, string] = ['TOTAL REÇU :', fcfaPDF(data.total)];
  return remise > 0 ? [['Remise :', `-${fcfaPDF(remise)}`], total] : [total];
}

export const genererRecuPDF = (data: RecuData) => {
  // Référence réelle de la commande ; les anciennes commandes sans référence gardent la forme tirée de l'identifiant
  const reference = data.reference || `#CMD-${data.commandeId.substring(data.commandeId.length - 4).toUpperCase()}`;
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
  });

  const vertForet = [30, 58, 31] as [number, number, number]; // #1e3a1f
  const grisTexte = [100, 116, 139] as [number, number, number];
  const noirTexte = [30, 41, 59] as [number, number, number];


  // --- EN-TÊTE COMPANY ---
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(22);
  doc.setTextColor(...vertForet);
  doc.text('AHITCHÉ', 14, 20);

  doc.setFontSize(9);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(...grisTexte);
  doc.text('Le marché suivi et organisé pour vous.', 14, 25);
  doc.text("Parce que votre santé n'a pas de prix.", 14, 30);
  doc.text(`Cotonou, Bénin | WhatsApp : ${WHATSAPP_AFFICHAGE.value}`, 14, 35);

  // --- BADGE REÇU / STATUT ---
  doc.setFontSize(16);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(...vertForet);
  doc.text('REÇU DE LIVRAISON', 196, 20, { align: 'right' });

  doc.setFontSize(9);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(21, 128, 61); // Vert succès
  doc.text(data.payee === false ? 'STATUT : LIVRÉE' : 'STATUT : LIVRÉE ET PAYÉE', 196, 26, { align: 'right' });

  // Ligne de séparation
  doc.setDrawColor(226, 232, 240);
  doc.setLineWidth(0.5);
  doc.line(14, 38, 196, 38);

  // --- BLOC DÉTAILS CLIENT & COMMANDE ---
  // Colonne Gauche : Client
  doc.setFontSize(10);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(...vertForet);
  doc.text('CLIENT', 14, 44);

  doc.setFont('helvetica', 'bold');
  doc.setTextColor(...noirTexte);
  doc.text(data.clientNom, 14, 50);

  doc.setFont('helvetica', 'normal');
  doc.setTextColor(...grisTexte);
  doc.setFontSize(9);
  doc.text(`E-mail : ${data.clientEmail}`, 14, 55);
  if (data.clientPhone) doc.text(`Tél. : ${data.clientPhone}`, 14, 60);
  if (data.clientQuartier) doc.text(`Quartier : ${data.clientQuartier}`, 14, 65);
  if (data.clientAdresse) doc.text(`Adresse : ${data.clientAdresse}`, 14, 70);

  // Colonne Droite : Commande
  doc.setFontSize(10);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(...vertForet);
  doc.text('INFORMATIONS COMMANDE', 120, 44);

  doc.setFontSize(9);
  // Libellés en gris, valeurs en noir (la référence en gras), une ligne tous les 6 mm
  const infos = infosCommandeRecu(data, reference, new Date().toLocaleDateString('fr-FR'));
  infos.forEach(([libelle, valeur], i) => {
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(...grisTexte);
    doc.text(libelle, 120, 50 + i * 6);
    doc.setFont('helvetica', i === 0 ? 'bold' : 'normal');
    doc.setTextColor(...noirTexte);
    doc.text(sansInsecable(valeur), 160, 50 + i * 6);
  });

  // --- TABLEAU DES ARTICLES ---
  autoTable(doc, {
    startY: Math.max(80, 50 + infos.length * 6 + 8),
    head: [['Désignation', 'Prix unitaire', 'Qté', 'Total']],
    body: lignesTableauRecu(data),
    headStyles: {
      fillColor: vertForet,
      textColor: [255, 255, 255],
      fontStyle: 'bold',
      fontSize: 9.5,
    },
    bodyStyles: {
      textColor: noirTexte,
      fontSize: 9,
    },
    columnStyles: {
      0: { cellWidth: 90 },
      1: { cellWidth: 35, halign: 'right' },
      2: { cellWidth: 20, halign: 'center' },
      3: { cellWidth: 37, halign: 'right' },
    },
    theme: 'striped',
  });

  // --- RECAPITULATIF FINANCIER ---
  const finalY = (finDernierTableau(doc) ?? 0) + 10;

  doc.setFontSize(11);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(...vertForet);
  recapitulatifRecu(data).forEach(([libelle, montant], i) => {
    doc.text(libelle, 130, finalY + i * 7);
    doc.text(montant, 196, finalY + i * 7, { align: 'right' });
  });

  // --- PIED DE PAGE ---
  doc.setDrawColor(226, 232, 240);
  doc.line(14, 275, 196, 275);

  doc.setFontSize(8);
  doc.setFont('helvetica', 'italic');
  doc.setTextColor(...grisTexte);
  doc.text('Merci pour votre confiance ! Pour toute question, contactez le service client Ahitché.', 105, 282, { align: 'center' });

  // Téléchargement direct du fichier
  doc.save(`Recu_Ahitche_${reference.replace(/[^\w-]+/g, '')}.pdf`);
};