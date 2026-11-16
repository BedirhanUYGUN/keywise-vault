from pydantic import BaseModel


class MessageResponse(BaseModel):
    message: str


class ApiCapabilitiesOut(BaseModel):
    secretContext: bool = True
    secretContextFilters: bool = True
    secretIdSearch: bool = True
    projectVaultKeyInitialization: bool = True
    companyVaultProvisioning: bool = True
    environmentExportPermissions: bool = True
