package blobstorage

type Config struct {
	StorageAccountName string `env:"AZURE_STORAGE_ACCOUNT"`
	StorageAccessKey   string `env:"AZURE_STORAGE_ACCESS_KEY"`
	// StorageURL and PublicURL are only set in development, where a stand-in for Azure runs in a container
	// that has another address for browsers.
	StorageURL string `env:"AZURE_STORAGE_URL"`
	PublicURL  string `env:"AZURE_STORAGE_PUBLIC_URL"`

	MaterialsContainer   string `env:"MATERIALS_CONTAINER"`
	AttachmentsContainer string `env:"ATTACHMENTS_CONTAINER"`
	// PreviewsContainer holds PDF copies that only admins can open.
	PreviewsContainer string `env:"PREVIEWS_CONTAINER, default=previews"`
}
