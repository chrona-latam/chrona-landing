# Fuentes primarias

- Levine ME, Lu AT, Quach A, et al. *An epigenetic biomarker of aging for lifespan and healthspan*. Aging (Albany NY). 2018;10(4):573-591. DOI: 10.18632/aging.101414.
- Supplementary Methods, equations and Table S1: https://www.aging-us.com/article/101414/supplementary/SD1/0/aging-v10i4-101414-supplementary-material-SD1.pdf
- Liu Z, Kuo PL, Horvath S, et al. *A new aging measure captures morbidity and mortality risk across diverse subpopulations from NHANES IV*. PLoS Med. 2018;15(12):e1002718. DOI: 10.1371/journal.pmed.1002718.

Clinical PhenoAge is not DNAm PhenoAge. The implementation uses the clinical formula, canonical units from Supplementary Table S1, natural logarithm for CRP, and the two Gompertz transformations. It is a research signal, not an individual clinical prognosis.

## Armonización CRP por ciclo

- NHANES 2009-2010 `LBXCRP`: mg/dL — https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2009/DataFiles/CRP_F.htm
- NHANES 2015-2016 `LBXHSCRP`: mg/L — https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2015/DataFiles/HSCRP_I.htm
- NHANES 2017-2018 `LBXHSCRP`: mg/L — https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/HSCRP_J.htm

Los ciclos 2015-2018 se dividen por 10 antes de aplicar la fórmula, cuya unidad canónica para CRP es mg/dL.
