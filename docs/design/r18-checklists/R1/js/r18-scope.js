/**
 * DelDOT AASHTO scope of accreditation (certificate generated 12/11/2026). Checklists exist only for these methods.
 * Source: docs/design/r18-checklists/deldot-scope.json (see build-scope.py). To update after AASHTO re-issues the scope,
 * replace the scope text, re-run the build, and ship the new js/r18-scope.js.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.R18Scope = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';
  const GENERATED = '2026-12-11';
  const SECTIONS = [{"id": "asphalt_binder", "label": "Asphalt Binder"}, {"id": "emulsified_asphalt", "label": "Emulsified Asphalt"}, {"id": "asphalt_mixture", "label": "Asphalt Mixture"}, {"id": "soil", "label": "Soil"}, {"id": "aggregate", "label": "Aggregate"}, {"id": "cement_chem", "label": "Cementitious Material - Chemical Tests"}, {"id": "cement_physical", "label": "Cement - Physical Tests"}, {"id": "concrete", "label": "Concrete"}, {"id": "slag_cement", "label": "Slag Cement"}, {"id": "uhpc", "label": "Ultra-High Performance Concrete (UHPC)"}];
  const METHODS = [
 {
  "key": "R-28",
  "designation": "AASHTO R 28",
  "body": "AASHTO",
  "title": "Accelerated Aging of Asphalt Binder Using a Pressurized Aging Vessel",
  "section": "asphalt_binder",
  "sections": [
   "asphalt_binder"
  ],
  "accredited_since": "2003-03-25",
  "covers": [],
  "merged_note": null
 },
 {
  "key": "R-29",
  "designation": "AASHTO R 29",
  "body": "AASHTO",
  "title": "Grading or Verifying the Performance Grade of an Asphalt Binder",
  "section": "asphalt_binder",
  "sections": [
   "asphalt_binder"
  ],
  "accredited_since": "2013-04-09",
  "covers": [],
  "merged_note": null
 },
 {
  "key": "T-48",
  "designation": "AASHTO T 48",
  "body": "AASHTO",
  "title": "Flash Point by Cleveland Open Cup",
  "section": "asphalt_binder",
  "sections": [
   "asphalt_binder"
  ],
  "accredited_since": "2003-03-25",
  "covers": [],
  "merged_note": null
 },
 {
  "key": "T-49",
  "designation": "AASHTO T 49",
  "body": "AASHTO",
  "title": "Penetration of Original Sample of Asphalt Cement",
  "section": "asphalt_binder",
  "sections": [
   "asphalt_binder"
  ],
  "accredited_since": "2003-03-25",
  "covers": [],
  "merged_note": null
 },
 {
  "key": "T-228",
  "designation": "AASHTO T 228",
  "body": "AASHTO",
  "title": "Specific Gravity (Relative Density) of Asphalt Cement",
  "section": "asphalt_binder",
  "sections": [
   "asphalt_binder"
  ],
  "accredited_since": "2003-03-25",
  "covers": [],
  "merged_note": null
 },
 {
  "key": "T-240",
  "designation": "AASHTO T 240",
  "body": "AASHTO",
  "title": "Rolling Thin-Film Oven Testing",
  "section": "asphalt_binder",
  "sections": [
   "asphalt_binder"
  ],
  "accredited_since": "2003-03-25",
  "covers": [],
  "merged_note": null
 },
 {
  "key": "T-313",
  "designation": "AASHTO T 313",
  "body": "AASHTO",
  "title": "Determining the Flexural Creep Stiffness of Asphalt Binder Using the Bending Beam Rheometer (BBR)",
  "section": "asphalt_binder",
  "sections": [
   "asphalt_binder"
  ],
  "accredited_since": "2003-03-25",
  "covers": [],
  "merged_note": null
 },
 {
  "key": "T-315",
  "designation": "AASHTO T 315",
  "body": "AASHTO",
  "title": "Determining the Rheological Properties of Asphalt Binder Using a Dynamic Shear Rheometer (DSR)",
  "section": "asphalt_binder",
  "sections": [
   "asphalt_binder"
  ],
  "accredited_since": "2003-03-25",
  "covers": [],
  "merged_note": null
 },
 {
  "key": "T-316",
  "designation": "AASHTO T 316",
  "body": "AASHTO",
  "title": "Viscosity Determination of Asphalt Binder Using Rotational Viscometer",
  "section": "asphalt_binder",
  "sections": [
   "asphalt_binder"
  ],
  "accredited_since": "2003-03-25",
  "covers": [],
  "merged_note": null
 },
 {
  "key": "T-350",
  "designation": "AASHTO T 350",
  "body": "AASHTO",
  "title": "Multiple Stress Creep and Recovery (MSCR)",
  "section": "asphalt_binder",
  "sections": [
   "asphalt_binder"
  ],
  "accredited_since": "2024-01-29",
  "covers": [],
  "merged_note": null
 },
 {
  "key": "T-59#DEMULSIBILITY",
  "designation": "AASHTO T 59 (Demulsibility)",
  "body": "AASHTO",
  "title": "Demulsibility",
  "section": "emulsified_asphalt",
  "sections": [
   "emulsified_asphalt"
  ],
  "accredited_since": "2003-03-25",
  "covers": [],
  "merged_note": null
 },
 {
  "key": "T-59#DENSITY",
  "designation": "AASHTO T 59 (Density)",
  "body": "AASHTO",
  "title": "Density",
  "section": "emulsified_asphalt",
  "sections": [
   "emulsified_asphalt"
  ],
  "accredited_since": "2003-03-25",
  "covers": [],
  "merged_note": null
 },
 {
  "key": "T-59#RESIDUE-BY-DISTILLATION",
  "designation": "AASHTO T 59 (Residue by Distillation)",
  "body": "AASHTO",
  "title": "Residue by Distillation",
  "section": "emulsified_asphalt",
  "sections": [
   "emulsified_asphalt"
  ],
  "accredited_since": "2003-03-25",
  "covers": [],
  "merged_note": null
 },
 {
  "key": "T-59#RESIDUE-BY-EVAPORATION",
  "designation": "AASHTO T 59 (Residue by Evaporation)",
  "body": "AASHTO",
  "title": "Residue by Evaporation",
  "section": "emulsified_asphalt",
  "sections": [
   "emulsified_asphalt"
  ],
  "accredited_since": "2003-03-25",
  "covers": [],
  "merged_note": null
 },
 {
  "key": "T-59#SIEVE-TEST",
  "designation": "AASHTO T 59 (Sieve Test)",
  "body": "AASHTO",
  "title": "Sieve Test",
  "section": "emulsified_asphalt",
  "sections": [
   "emulsified_asphalt"
  ],
  "accredited_since": "2003-03-25",
  "covers": [],
  "merged_note": null
 },
 {
  "key": "T-59-T-72#SAYBOLT-FUROL",
  "designation": "AASHTO T 72 (via T 59)",
  "body": "AASHTO",
  "title": "Saybolt Furol viscosity of emulsified asphalt (two test temperatures)",
  "section": "emulsified_asphalt",
  "sections": [
   "emulsified_asphalt"
  ],
  "accredited_since": "2003-03-25",
  "covers": [],
  "merged_note": "Two temperatures listed separately on the scope; one template covers both."
 },
 {
  "key": "R-59",
  "designation": "AASHTO R 59",
  "body": "AASHTO",
  "title": "Recovery of Asphalt from Solution by Abson Method",
  "section": "asphalt_mixture",
  "sections": [
   "asphalt_mixture"
  ],
  "accredited_since": "2003-03-25",
  "covers": [],
  "merged_note": null
 },
 {
  "key": "R-79",
  "designation": "AASHTO R 79",
  "body": "AASHTO",
  "title": "Rapid Drying of Compacted Asphalt Mixture Specimens Using Vacuum Drying Apparatus",
  "section": "asphalt_mixture",
  "sections": [
   "asphalt_mixture"
  ],
  "accredited_since": "2026-05-19",
  "covers": [],
  "merged_note": null
 },
 {
  "key": "T-30",
  "designation": "AASHTO T 30",
  "body": "AASHTO",
  "title": "Mechanical Analysis of Extracted Aggregate",
  "section": "asphalt_mixture",
  "sections": [
   "asphalt_mixture"
  ],
  "accredited_since": "2003-03-25",
  "covers": [],
  "merged_note": null
 },
 {
  "key": "T-164",
  "designation": "AASHTO T 164",
  "body": "AASHTO",
  "title": "Quantitative Extraction of Asphalt Binder from Hot Mix Asphalt (HMA)",
  "section": "asphalt_mixture",
  "sections": [
   "asphalt_mixture"
  ],
  "accredited_since": "2003-03-25",
  "covers": [],
  "merged_note": null
 },
 {
  "key": "T-166",
  "designation": "AASHTO T 166",
  "body": "AASHTO",
  "title": "Bulk Specific Gravity of Compacted Hot Mix Asphalt Using Saturated Surface-Dry Specimens",
  "section": "asphalt_mixture",
  "sections": [
   "asphalt_mixture"
  ],
  "accredited_since": "2003-03-25",
  "covers": [],
  "merged_note": null
 },
 {
  "key": "T-209",
  "designation": "AASHTO T 209",
  "body": "AASHTO",
  "title": "Maximum Specific Gravity of Hot Mix Asphalt Paving Mixtures",
  "section": "asphalt_mixture",
  "sections": [
   "asphalt_mixture"
  ],
  "accredited_since": "2003-03-25",
  "covers": [],
  "merged_note": null
 },
 {
  "key": "T-269",
  "designation": "AASHTO T 269",
  "body": "AASHTO",
  "title": "Percent Air Voids in Compacted Dense and Open Bituminous Paving Mixtures",
  "section": "asphalt_mixture",
  "sections": [
   "asphalt_mixture"
  ],
  "accredited_since": "2003-03-25",
  "covers": [],
  "merged_note": null
 },
 {
  "key": "T-308",
  "designation": "AASHTO T 308",
  "body": "AASHTO",
  "title": "Determining the Asphalt Content of Hot Mix Asphalt (HMA) by the Ignition Method",
  "section": "asphalt_mixture",
  "sections": [
   "asphalt_mixture"
  ],
  "accredited_since": "2003-03-25",
  "covers": [],
  "merged_note": null
 },
 {
  "key": "T-312",
  "designation": "AASHTO T 312",
  "body": "AASHTO",
  "title": "Preparing and Determining the Density of Hot Mix Asphalt (HMA) Specimens by Means of the Superpave Gyratory Compactor",
  "section": "asphalt_mixture",
  "sections": [
   "asphalt_mixture"
  ],
  "accredited_since": "2003-03-25",
  "covers": [],
  "merged_note": null
 },
 {
  "key": "D-3549",
  "designation": "ASTM D3549",
  "body": "ASTM",
  "title": "Thickness or Height of Compacted Bituminous Paving Mixture Specimens",
  "section": "asphalt_mixture",
  "sections": [
   "asphalt_mixture"
  ],
  "accredited_since": "2021-04-16",
  "covers": [],
  "merged_note": null
 },
 {
  "key": "R-58",
  "designation": "AASHTO R 58",
  "body": "AASHTO",
  "title": "Dry Preparation of Disturbed Soil and Soil Aggregate Samples for Test",
  "section": "soil",
  "sections": [
   "soil"
  ],
  "accredited_since": "2003-03-25",
  "covers": [],
  "merged_note": null
 },
 {
  "key": "T-88",
  "designation": "AASHTO T 88",
  "body": "AASHTO",
  "title": "Particle Size Analysis of Soils by Hydrometer",
  "section": "soil",
  "sections": [
   "soil"
  ],
  "accredited_since": "2003-03-25",
  "covers": [],
  "merged_note": null
 },
 {
  "key": "T-89",
  "designation": "AASHTO T 89",
  "body": "AASHTO",
  "title": "Determining the Liquid Limit of Soils (Atterberg Limits)",
  "section": "soil",
  "sections": [
   "soil"
  ],
  "accredited_since": "2003-03-25",
  "covers": [],
  "merged_note": null
 },
 {
  "key": "T-90",
  "designation": "AASHTO T 90",
  "body": "AASHTO",
  "title": "Plastic Limit of Soils (Atterberg Limits)",
  "section": "soil",
  "sections": [
   "soil"
  ],
  "accredited_since": "2003-03-25",
  "covers": [],
  "merged_note": null
 },
 {
  "key": "T-100",
  "designation": "AASHTO T 100",
  "body": "AASHTO",
  "title": "Specific Gravity of Soils",
  "section": "soil",
  "sections": [
   "soil"
  ],
  "accredited_since": "2003-03-25",
  "covers": [],
  "merged_note": null
 },
 {
  "key": "T-265",
  "designation": "AASHTO T 265",
  "body": "AASHTO",
  "title": "Laboratory Determination of Moisture Content of Soils",
  "section": "soil",
  "sections": [
   "soil"
  ],
  "accredited_since": "2003-03-25",
  "covers": [],
  "merged_note": null
 },
 {
  "key": "R-76",
  "designation": "AASHTO R 76",
  "body": "AASHTO",
  "title": "Reducing Samples of Aggregate to Testing Size",
  "section": "aggregate",
  "sections": [
   "aggregate"
  ],
  "accredited_since": "2003-03-25",
  "covers": [],
  "merged_note": null
 },
 {
  "key": "T-11",
  "designation": "AASHTO T 11",
  "body": "AASHTO",
  "title": "Materials Finer Than 75-µm (No. 200) Sieve in Mineral Aggregates by Washing",
  "section": "aggregate",
  "sections": [
   "aggregate"
  ],
  "accredited_since": "2003-03-25",
  "covers": [],
  "merged_note": null
 },
 {
  "key": "T-19",
  "designation": "AASHTO T 19",
  "body": "AASHTO",
  "title": "Bulk Density (“Unit Weight”) and Voids in Aggregate",
  "section": "aggregate",
  "sections": [
   "aggregate"
  ],
  "accredited_since": "2003-03-25",
  "covers": [],
  "merged_note": null
 },
 {
  "key": "T-27",
  "designation": "AASHTO T 27",
  "body": "AASHTO",
  "title": "Sieve Analysis of Fine and Coarse Aggregates",
  "section": "aggregate",
  "sections": [
   "aggregate"
  ],
  "accredited_since": "2003-03-25",
  "covers": [],
  "merged_note": null
 },
 {
  "key": "T-84",
  "designation": "AASHTO T 84",
  "body": "AASHTO",
  "title": "Specific Gravity (Relative Density) and Absorption of Fine Aggregate",
  "section": "aggregate",
  "sections": [
   "aggregate"
  ],
  "accredited_since": "2003-03-25",
  "covers": [],
  "merged_note": null
 },
 {
  "key": "T-85",
  "designation": "AASHTO T 85",
  "body": "AASHTO",
  "title": "Specific Gravity and Absorption of Coarse Aggregate",
  "section": "aggregate",
  "sections": [
   "aggregate"
  ],
  "accredited_since": "2003-03-25",
  "covers": [],
  "merged_note": null
 },
 {
  "key": "T-96",
  "designation": "AASHTO T 96",
  "body": "AASHTO",
  "title": "Resistance to Abrasion of Small-Size Coarse Aggregate by Abrasion and Impact in the Los Angeles Machine",
  "section": "aggregate",
  "sections": [
   "aggregate"
  ],
  "accredited_since": "2003-03-25",
  "covers": [],
  "merged_note": null
 },
 {
  "key": "T-255",
  "designation": "AASHTO T 255",
  "body": "AASHTO",
  "title": "Total Moisture Content of Aggregate by Drying",
  "section": "aggregate",
  "sections": [
   "aggregate"
  ],
  "accredited_since": "2003-03-25",
  "covers": [],
  "merged_note": null
 },
 {
  "key": "T-105#XRF",
  "designation": "AASHTO T 105 (XRF oxides)",
  "body": "AASHTO",
  "title": "X-ray fluorescence analysis of cementitious material (oxides)",
  "section": "cement_chem",
  "sections": [
   "cement_chem"
  ],
  "accredited_since": "2001-05-01",
  "covers": [
   "Aluminum Oxide",
   "Calcium Oxide",
   "Ferric Oxide",
   "Magnesium Oxide",
   "Manganic Oxide",
   "Phosphorus Pentoxide",
   "Potassium Oxide",
   "Silicon Dioxide",
   "Sodium Oxide",
   "Sulfur Trioxide",
   "Titanium Dioxide"
  ],
  "merged_note": "Individual oxides are listed separately on the scope; one XRF template covers all of them."
 },
 {
  "key": "T-105#LOI",
  "designation": "AASHTO T 105 (Loss on ignition)",
  "body": "AASHTO",
  "title": "Loss on ignition of cementitious material (reference method)",
  "section": "cement_chem",
  "sections": [
   "cement_chem",
   "cement_physical"
  ],
  "accredited_since": "2001-05-01",
  "covers": [],
  "merged_note": null
 },
 {
  "key": "C-114#XRF",
  "designation": "ASTM C 114 (XRF oxides)",
  "body": "ASTM",
  "title": "X-ray fluorescence analysis of cementitious material (oxides)",
  "section": "cement_chem",
  "sections": [
   "cement_chem"
  ],
  "accredited_since": "2001-05-01",
  "covers": [
   "Aluminum Oxide",
   "Calcium Oxide",
   "Ferric Oxide",
   "Magnesium Oxide",
   "Manganic Oxide",
   "Phosphorus Pentoxide",
   "Potassium Oxide",
   "Silicon Dioxide",
   "Sodium Oxide",
   "Sulfur Trioxide",
   "Titanium Dioxide"
  ],
  "merged_note": "Individual oxides are listed separately on the scope; one XRF template covers all of them."
 },
 {
  "key": "C-114#LOI",
  "designation": "ASTM C 114 (Loss on ignition)",
  "body": "ASTM",
  "title": "Loss on ignition of cementitious material (reference method)",
  "section": "cement_chem",
  "sections": [
   "cement_chem",
   "cement_physical"
  ],
  "accredited_since": "2001-05-01",
  "covers": [],
  "merged_note": null
 },
 {
  "key": "M-201",
  "designation": "AASHTO M 201",
  "body": "AASHTO",
  "title": "Moist Cabinets, Moist Rooms, and Water Storage Tanks Used in the testing of Hydraulic Cements and Concretes",
  "section": "cement_physical",
  "sections": [
   "cement_physical",
   "concrete",
   "slag_cement"
  ],
  "accredited_since": "2014-04-18",
  "covers": [],
  "merged_note": null
 },
 {
  "key": "R-71",
  "designation": "AASHTO R 71",
  "body": "AASHTO",
  "title": "Sampling and the Amount of Testing of Hydraulic Cement",
  "section": "cement_physical",
  "sections": [
   "cement_physical"
  ],
  "accredited_since": "2014-06-12",
  "covers": [],
  "merged_note": null
 },
 {
  "key": "R-115",
  "designation": "AASHTO R 115",
  "body": "AASHTO",
  "title": "Mechanical Mixing of Hydraulic Cement Pastes and Mortars of Plastic Consistency",
  "section": "cement_physical",
  "sections": [
   "cement_physical",
   "concrete",
   "slag_cement"
  ],
  "accredited_since": "2001-05-01",
  "covers": [],
  "merged_note": null
 },
 {
  "key": "T-106",
  "designation": "AASHTO T 106",
  "body": "AASHTO",
  "title": "Compressive Strength of Hydraulic Cement Mortars (Using 2-in. Cube Specimens)",
  "section": "cement_physical",
  "sections": [
   "cement_physical",
   "slag_cement"
  ],
  "accredited_since": "2001-05-01",
  "covers": [],
  "merged_note": null
 },
 {
  "key": "T-107",
  "designation": "AASHTO T 107",
  "body": "AASHTO",
  "title": "Autoclave Expansion of Hydraulic Cement",
  "section": "cement_physical",
  "sections": [
   "cement_physical"
  ],
  "accredited_since": "2001-05-01",
  "covers": [],
  "merged_note": null
 },
 {
  "key": "T-129",
  "designation": "AASHTO T 129",
  "body": "AASHTO",
  "title": "Normal Consistency of Hydraulic Cement",
  "section": "cement_physical",
  "sections": [
   "cement_physical"
  ],
  "accredited_since": "2001-05-01",
  "covers": [],
  "merged_note": null
 },
 {
  "key": "T-131",
  "designation": "AASHTO T 131",
  "body": "AASHTO",
  "title": "Time of Setting of Hydraulic Cement by Vicat Needle",
  "section": "cement_physical",
  "sections": [
   "cement_physical"
  ],
  "accredited_since": "2014-06-12",
  "covers": [],
  "merged_note": null
 },
 {
  "key": "T-133",
  "designation": "AASHTO T 133",
  "body": "AASHTO",
  "title": "Density of Hydraulic Cement",
  "section": "cement_physical",
  "sections": [
   "cement_physical",
   "slag_cement"
  ],
  "accredited_since": "2018-06-28",
  "covers": [],
  "merged_note": null
 },
 {
  "key": "T-137",
  "designation": "AASHTO T 137",
  "body": "AASHTO",
  "title": "Air Content of Hydraulic Cement Mortar",
  "section": "cement_physical",
  "sections": [
   "cement_physical",
   "slag_cement"
  ],
  "accredited_since": "2001-05-01",
  "covers": [],
  "merged_note": null
 },
 {
  "key": "T-153",
  "designation": "AASHTO T 153",
  "body": "AASHTO",
  "title": "Fineness of Hydraulic Cement by Air Permeability Apparatus",
  "section": "cement_physical",
  "sections": [
   "cement_physical",
   "slag_cement"
  ],
  "accredited_since": "2001-05-01",
  "covers": [],
  "merged_note": null
 },
 {
  "key": "T-154",
  "designation": "AASHTO T 154",
  "body": "AASHTO",
  "title": "Time of Setting of Hydraulic-Cement Paste by Gillmore Needles",
  "section": "cement_physical",
  "sections": [
   "cement_physical"
  ],
  "accredited_since": "2001-05-01",
  "covers": [],
  "merged_note": null
 },
 {
  "key": "C-109",
  "designation": "ASTM C109",
  "body": "ASTM",
  "title": "Compressive Strength of Hydraulic Cement Mortars (Using 2-in. Cube Specimens)",
  "section": "cement_physical",
  "sections": [
   "cement_physical",
   "slag_cement"
  ],
  "accredited_since": "2001-05-01",
  "covers": [],
  "merged_note": null
 },
 {
  "key": "C-151",
  "designation": "ASTM C151",
  "body": "ASTM",
  "title": "Autoclave Expansion of Hydraulic Cement",
  "section": "cement_physical",
  "sections": [
   "cement_physical"
  ],
  "accredited_since": "2001-05-01",
  "covers": [],
  "merged_note": null
 },
 {
  "key": "C-183",
  "designation": "ASTM C183",
  "body": "ASTM",
  "title": "Sampling and the Amount of Testing of Hydraulic Cement",
  "section": "cement_physical",
  "sections": [
   "cement_physical"
  ],
  "accredited_since": "2001-05-01",
  "covers": [],
  "merged_note": null
 },
 {
  "key": "C-185",
  "designation": "ASTM C185",
  "body": "ASTM",
  "title": "Air Content of Hydraulic Cement Mortar",
  "section": "cement_physical",
  "sections": [
   "cement_physical",
   "slag_cement"
  ],
  "accredited_since": "2001-05-01",
  "covers": [],
  "merged_note": null
 },
 {
  "key": "C-187",
  "designation": "ASTM C187",
  "body": "ASTM",
  "title": "Normal Consistency of Hydraulic Cement",
  "section": "cement_physical",
  "sections": [
   "cement_physical"
  ],
  "accredited_since": "2001-05-01",
  "covers": [],
  "merged_note": null
 },
 {
  "key": "C-188",
  "designation": "ASTM C188",
  "body": "ASTM",
  "title": "Density of Hydraulic Cement",
  "section": "cement_physical",
  "sections": [
   "cement_physical",
   "slag_cement"
  ],
  "accredited_since": "2018-06-28",
  "covers": [],
  "merged_note": null
 },
 {
  "key": "C-191",
  "designation": "ASTM C191",
  "body": "ASTM",
  "title": "Time of Setting of Hydraulic Cement by Vicat Needle",
  "section": "cement_physical",
  "sections": [
   "cement_physical"
  ],
  "accredited_since": "2011-06-09",
  "covers": [],
  "merged_note": null
 },
 {
  "key": "C-204",
  "designation": "ASTM C204",
  "body": "ASTM",
  "title": "Fineness of Hydraulic Cement by Air Permeability Apparatus",
  "section": "cement_physical",
  "sections": [
   "cement_physical",
   "slag_cement"
  ],
  "accredited_since": "2001-05-01",
  "covers": [],
  "merged_note": null
 },
 {
  "key": "C-266",
  "designation": "ASTM C266",
  "body": "ASTM",
  "title": "Time of Setting of Hydraulic-Cement Paste by Gillmore Needles",
  "section": "cement_physical",
  "sections": [
   "cement_physical"
  ],
  "accredited_since": "2001-05-01",
  "covers": [],
  "merged_note": null
 },
 {
  "key": "C-305",
  "designation": "ASTM C305",
  "body": "ASTM",
  "title": "Mechanical Mixing of Hydraulic Cement Pastes and Mortars of Plastic Consistency",
  "section": "cement_physical",
  "sections": [
   "cement_physical",
   "concrete",
   "slag_cement"
  ],
  "accredited_since": "2001-05-01",
  "covers": [],
  "merged_note": null
 },
 {
  "key": "C-511",
  "designation": "ASTM C511",
  "body": "ASTM",
  "title": "Moist Cabinets, Moist Rooms, and Water Storage Tanks Used in the testing of Hydraulic Cements and Concretes",
  "section": "cement_physical",
  "sections": [
   "cement_physical",
   "concrete",
   "slag_cement"
  ],
  "accredited_since": "2014-04-18",
  "covers": [],
  "merged_note": null
 },
 {
  "key": "C-1038",
  "designation": "ASTM C1038",
  "body": "ASTM",
  "title": "Expansion of Hydraulic Cement Mortar Bars Stored in Water",
  "section": "cement_physical",
  "sections": [
   "cement_physical",
   "slag_cement"
  ],
  "accredited_since": "2025-01-06",
  "covers": [],
  "merged_note": null
 },
 {
  "key": "C-1437",
  "designation": "ASTM C1437",
  "body": "ASTM",
  "title": "Flow of Hydraulic Cement Mortar",
  "section": "cement_physical",
  "sections": [
   "cement_physical",
   "slag_cement"
  ],
  "accredited_since": "2001-05-01",
  "covers": [],
  "merged_note": null
 },
 {
  "key": "R-39",
  "designation": "AASHTO R 39",
  "body": "AASHTO",
  "title": "Making and Curing Concrete Test Specimens in the Laboratory",
  "section": "concrete",
  "sections": [
   "concrete"
  ],
  "accredited_since": "2025-10-15",
  "covers": [],
  "merged_note": null
 },
 {
  "key": "R-60",
  "designation": "AASHTO R 60",
  "body": "AASHTO",
  "title": "Sampling Freshly Mixed Concrete",
  "section": "concrete",
  "sections": [
   "concrete"
  ],
  "accredited_since": "2001-05-01",
  "covers": [],
  "merged_note": null
 },
 {
  "key": "R-100",
  "designation": "AASHTO R 100",
  "body": "AASHTO",
  "title": "Making and Curing Concrete Test Specimens in the Field",
  "section": "concrete",
  "sections": [
   "concrete"
  ],
  "accredited_since": "2001-05-01",
  "covers": [],
  "merged_note": null
 },
 {
  "key": "T-22",
  "designation": "AASHTO T 22",
  "body": "AASHTO",
  "title": "Compressive Strength of Cylindrical Concrete Specimens",
  "section": "concrete",
  "sections": [
   "concrete"
  ],
  "accredited_since": "2001-05-01",
  "covers": [],
  "merged_note": null
 },
 {
  "key": "T-119",
  "designation": "AASHTO T 119",
  "body": "AASHTO",
  "title": "Slump of Hydraulic Cement Concrete",
  "section": "concrete",
  "sections": [
   "concrete"
  ],
  "accredited_since": "2001-05-01",
  "covers": [],
  "merged_note": null
 },
 {
  "key": "T-121",
  "designation": "AASHTO T 121",
  "body": "AASHTO",
  "title": "Density (Unit Weight), Yield, and Air Content of Concrete",
  "section": "concrete",
  "sections": [
   "concrete"
  ],
  "accredited_since": "2001-05-01",
  "covers": [],
  "merged_note": null
 },
 {
  "key": "T-152",
  "designation": "AASHTO T 152",
  "body": "AASHTO",
  "title": "Air Content of Freshly Mixed Concrete by the Pressure Method",
  "section": "concrete",
  "sections": [
   "concrete"
  ],
  "accredited_since": "2001-05-01",
  "covers": [],
  "merged_note": null
 },
 {
  "key": "T-196",
  "designation": "AASHTO T 196",
  "body": "AASHTO",
  "title": "Air Content of Freshly Mixed Concrete by the Volumetric Method",
  "section": "concrete",
  "sections": [
   "concrete"
  ],
  "accredited_since": "2001-05-01",
  "covers": [],
  "merged_note": null
 },
 {
  "key": "T-277",
  "designation": "AASHTO T 277",
  "body": "AASHTO",
  "title": "Electrical Indication of Concrete's Ability to Resist Chloride Ion Penetration",
  "section": "concrete",
  "sections": [
   "concrete"
  ],
  "accredited_since": "2014-06-12",
  "covers": [],
  "merged_note": null
 },
 {
  "key": "T-303",
  "designation": "AASHTO T 303",
  "body": "AASHTO",
  "title": "Potential Alkali Reactivity of Aggregates (Mortar-Bar Method)",
  "section": "concrete",
  "sections": [
   "concrete"
  ],
  "accredited_since": "2014-06-12",
  "covers": [],
  "merged_note": null
 },
 {
  "key": "T-309",
  "designation": "AASHTO T 309",
  "body": "AASHTO",
  "title": "Temperature of Freshly Mixed Portland Cement Concrete",
  "section": "concrete",
  "sections": [
   "concrete"
  ],
  "accredited_since": "2014-04-18",
  "covers": [],
  "merged_note": null
 },
 {
  "key": "T-358",
  "designation": "AASHTO T 358",
  "body": "AASHTO",
  "title": "Surface Resistivity Indication of Concrete’s Ability to Resist Chloride Ion Penetration",
  "section": "concrete",
  "sections": [
   "concrete"
  ],
  "accredited_since": "2018-06-28",
  "covers": [],
  "merged_note": null
 },
 {
  "key": "C-31",
  "designation": "ASTM C31",
  "body": "ASTM",
  "title": "Making and Curing Concrete Test Specimens in the Field",
  "section": "concrete",
  "sections": [
   "concrete"
  ],
  "accredited_since": "2001-05-01",
  "covers": [],
  "merged_note": null
 },
 {
  "key": "C-39",
  "designation": "ASTM C39",
  "body": "ASTM",
  "title": "Compressive Strength of Cylindrical Concrete Specimens",
  "section": "concrete",
  "sections": [
   "concrete"
  ],
  "accredited_since": "2001-05-01",
  "covers": [],
  "merged_note": null
 },
 {
  "key": "C-138",
  "designation": "ASTM C138",
  "body": "ASTM",
  "title": "Density (Unit Weight), Yield, and Air Content of Concrete",
  "section": "concrete",
  "sections": [
   "concrete"
  ],
  "accredited_since": "2001-05-01",
  "covers": [],
  "merged_note": null
 },
 {
  "key": "C-143",
  "designation": "ASTM C143",
  "body": "ASTM",
  "title": "Slump of Hydraulic Cement Concrete",
  "section": "concrete",
  "sections": [
   "concrete"
  ],
  "accredited_since": "2001-05-01",
  "covers": [],
  "merged_note": null
 },
 {
  "key": "C-172",
  "designation": "ASTM C172",
  "body": "ASTM",
  "title": "Sampling Freshly Mixed Concrete",
  "section": "concrete",
  "sections": [
   "concrete"
  ],
  "accredited_since": "2001-05-01",
  "covers": [],
  "merged_note": null
 },
 {
  "key": "C-173",
  "designation": "ASTM C173",
  "body": "ASTM",
  "title": "Air Content of Freshly Mixed Concrete by the Volumetric Method",
  "section": "concrete",
  "sections": [
   "concrete"
  ],
  "accredited_since": "2001-05-01",
  "covers": [],
  "merged_note": null
 },
 {
  "key": "C-192",
  "designation": "ASTM C192",
  "body": "ASTM",
  "title": "Making and Curing Concrete Test Specimens in the Laboratory",
  "section": "concrete",
  "sections": [
   "concrete"
  ],
  "accredited_since": "2025-10-15",
  "covers": [],
  "merged_note": null
 },
 {
  "key": "C-231",
  "designation": "ASTM C231",
  "body": "ASTM",
  "title": "Air Content of Freshly Mixed Concrete by the Pressure Method",
  "section": "concrete",
  "sections": [
   "concrete"
  ],
  "accredited_since": "2001-05-01",
  "covers": [],
  "merged_note": null
 },
 {
  "key": "C-1064",
  "designation": "ASTM C1064",
  "body": "ASTM",
  "title": "Temperature of Freshly Mixed Portland Cement Concrete",
  "section": "concrete",
  "sections": [
   "concrete"
  ],
  "accredited_since": "2001-05-01",
  "covers": [],
  "merged_note": null
 },
 {
  "key": "C-1202",
  "designation": "ASTM C1202",
  "body": "ASTM",
  "title": "Electrical Indication of Concrete's Ability to Resist Chloride Ion Penetration",
  "section": "concrete",
  "sections": [
   "concrete"
  ],
  "accredited_since": "2001-05-01",
  "covers": [],
  "merged_note": null
 },
 {
  "key": "C-1231",
  "designation": "ASTM C1231",
  "body": "ASTM",
  "title": "Use of Unbonded Caps in Determination of Compressive Strength of Hardened Concrete Cylinders",
  "section": "concrete",
  "sections": [
   "concrete"
  ],
  "accredited_since": "2023-07-13",
  "covers": [],
  "merged_note": null
 },
 {
  "key": "C-1260",
  "designation": "ASTM C1260",
  "body": "ASTM",
  "title": "Potential Alkali Reactivity of Aggregates (Mortar-Bar Method)",
  "section": "concrete",
  "sections": [
   "concrete"
  ],
  "accredited_since": "2001-05-01",
  "covers": [],
  "merged_note": null
 },
 {
  "key": "C-1856-C-39",
  "designation": "ASTM C1856 (with C39)",
  "body": "ASTM",
  "title": "Compressive Strength of Cylindrical Ultra-High Performance Concrete Specimens",
  "section": "uhpc",
  "sections": [
   "uhpc"
  ],
  "accredited_since": "2026-05-19",
  "covers": [],
  "merged_note": null
 },
 {
  "key": "C-1856-C-511",
  "designation": "ASTM C1856 (with C511)",
  "body": "ASTM",
  "title": "Curing Specimens of Ultra-High Performance Concrete",
  "section": "uhpc",
  "sections": [
   "uhpc"
  ],
  "accredited_since": "2026-05-19",
  "covers": [],
  "merged_note": null
 }
];
  function byKey(key) { const k = String(key || '').trim().toUpperCase(); return METHODS.find(function (m) { return m.key === k; }) || null; }
  return { GENERATED: GENERATED, SECTIONS: SECTIONS, METHODS: METHODS, byKey: byKey };
});
